package main

import (
	"database/sql"
	"errors"
	"regexp"
	"strings"
)

var friendCodePattern = regexp.MustCompile(`^[A-Z0-9]{6}$`)

type FriendContact struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	Status string `json:"status"`
}

func (a *App) validFriendPeer(peer string) bool {
	return a.db != nil && friendCodePattern.MatchString(peer) && peer != a.directCode
}

func (a *App) ListFriendContacts() ([]FriendContact, error) {
	contacts := make([]FriendContact, 0)
	if a.db == nil {
		return contacts, nil
	}
	rows, err := a.db.Query("SELECT peer, name, status FROM friend_contact WHERE peer <> ? ORDER BY name, peer", a.GetPersonalChannelCode())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var contact FriendContact
		if err := rows.Scan(&contact.Code, &contact.Name, &contact.Status); err != nil {
			return nil, err
		}
		contacts = append(contacts, contact)
	}
	return contacts, rows.Err()
}

func (a *App) SetFriendContact(peer, name, action string) error {
	peer = strings.ToUpper(strings.TrimSpace(peer))
	name = strings.TrimSpace(name)
	if !a.validFriendPeer(peer) || len(name) > 255 {
		return errors.New("ingresa un código de usuario válido")
	}
	if name == "" {
		name = peer
	}
	username := a.GetUsername()
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var result sql.Result
	switch action {
	case "request":
		result, err = tx.Exec(`INSERT INTO friend_contact(peer, name, status) VALUES (?, ?, 'outgoing')
			ON CONFLICT(peer) DO UPDATE SET name = excluded.name, status = 'outgoing' WHERE status IN ('rejected', 'removed')`, peer, name)
	case "accept", "reject":
		status := "accepted"
		if action == "reject" {
			status = "rejected"
		}
		result, err = tx.Exec("UPDATE friend_contact SET status = ? WHERE peer = ? AND status = 'incoming'", status, peer)
	case "block":
		result, err = tx.Exec(`INSERT INTO friend_contact(peer, name, status) VALUES (?, ?, 'blocked')
			ON CONFLICT(peer) DO UPDATE SET status = 'blocked'`, peer, name)
		if err == nil {
			_, err = tx.Exec("DELETE FROM direct_message WHERE peer = ? AND own = 1 AND delivered = 0 AND kind LIKE 'friend_%'", peer)
		}
	case "remove":
		result, err = tx.Exec(`INSERT INTO friend_contact(peer, name, status) VALUES (?, ?, 'removed')
			ON CONFLICT(peer) DO UPDATE SET status = 'removed' WHERE status <> 'blocked'`, peer, name)
		if err == nil {
			_, err = tx.Exec("DELETE FROM direct_message WHERE peer = ? AND own = 1 AND delivered = 0 AND kind = 'friend_request'", peer)
		}
	default:
		return errors.New("acción de contacto inválida")
	}
	if err != nil {
		return err
	}
	if changed, err := result.RowsAffected(); err != nil || changed != 1 {
		return errors.New("la solicitud ya fue procesada o el contacto está bloqueado")
	}
	notifyPeer := action == "request" || action == "accept" || action == "reject"
	if notifyPeer {
		_, err = tx.Exec("INSERT INTO direct_message(peer, token, own, sender, kind, body) VALUES (?, ?, 1, ?, ?, '')",
			peer, directToken(), username, "friend_"+action)
		if err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	a.directChanged()
	if notifyPeer && a.ctx != nil {
		go a.connectDirect(peer)
	}
	return nil
}

func applyFriendPacket(tx *sql.Tx, peer string, packet directPacket) error {
	switch packet.Kind {
	case "friend_request":
		_, err := tx.Exec(`INSERT INTO friend_contact(peer, name, status) VALUES (?, ?, 'incoming')
			ON CONFLICT(peer) DO UPDATE SET name = excluded.name, status = 'incoming'
			WHERE status IN ('outgoing', 'rejected', 'removed')`, peer, packet.Sender)
		return err
	case "friend_accept", "friend_reject":
		status := "accepted"
		if packet.Kind == "friend_reject" {
			status = "rejected"
		}
		_, err := tx.Exec("UPDATE friend_contact SET status = ?, name = ? WHERE peer = ? AND status IN ('outgoing', 'incoming')",
			status, packet.Sender, peer)
		return err
	}
	return nil
}
