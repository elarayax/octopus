package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const signedChannelOffer = "octopus-channel-v1:"

type channelOffer struct {
	From      string `json:"from"`
	To        string `json:"to"`
	SDP       string `json:"sdp"`
	Invite    string `json:"invite"`
	Public    string `json:"public"`
	Signature string `json:"signature"`
}

func offerPayload(o channelOffer) []byte {
	raw, _ := json.Marshal([]string{"octopus-channel-v1", o.From, o.To, o.SDP, o.Invite})
	return raw
}

func (a *App) signChannelOffer(to, sdp, invite string) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	seed, err := os.ReadFile(filepath.Join(home, ".chat_p2p", "identity.key"))
	if err != nil || len(seed) == 0 {
		return "", errors.New("identidad local no disponible")
	}
	hash := sha256.Sum256(seed)
	key := ed25519.NewKeyFromSeed(hash[:])
	o := channelOffer{From: a.directCode, To: to, SDP: sdp, Invite: invite,
		Public: base64.RawStdEncoding.EncodeToString(key.Public().(ed25519.PublicKey))}
	o.Signature = base64.RawStdEncoding.EncodeToString(ed25519.Sign(key, offerPayload(o)))
	raw, _ := json.Marshal(o)
	return signedChannelOffer + base64.RawStdEncoding.EncodeToString(raw), nil
}

func verifyChannelOffer(raw, from, to string) (channelOffer, error) {
	var o channelOffer
	data, err := base64.RawStdEncoding.DecodeString(strings.TrimPrefix(raw, signedChannelOffer))
	if err != nil || json.Unmarshal(data, &o) != nil || o.From != from || o.To != to || !friendCodePattern.MatchString(from) {
		return o, errors.New("oferta inválida")
	}
	pub, e1 := base64.RawStdEncoding.DecodeString(o.Public)
	sig, e2 := base64.RawStdEncoding.DecodeString(o.Signature)
	if e1 != nil || e2 != nil || len(pub) != ed25519.PublicKeySize || !ed25519.Verify(pub, offerPayload(o), sig) {
		return o, errors.New("firma inválida")
	}
	return o, nil
}

// Pin the signing key on first admission; subsequent connections must use it.
func (a *App) admitChannelOffer(o channelOffer) error {
	config, err := a.loadChannelAdministration(o.To)
	if err == sql.ErrNoRows {
		return nil
	} // Legacy personal channel without managed policy.
	if err != nil {
		return err
	}
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var key, status string
	err = tx.QueryRow("SELECT public_key, status FROM channel_membership WHERE channel_code = ? AND user_code = ?", o.To, o.From).Scan(&key, &status)
	if err == nil {
		if key != o.Public || status != "active" {
			return errors.New("identidad o acceso rechazado")
		}
		return tx.Commit()
	}
	if err != sql.ErrNoRows {
		return err
	}
	role := "member"
	if config.Privacy.Access == "Privado" || config.Privacy.Approval || o.Invite != "" {
		if o.Invite == "" {
			return errors.New("se requiere una invitación")
		}
		err = tx.QueryRow(`SELECT role_id FROM channel_invitation WHERE code = ? AND channel_code = ?
			AND owner_code = ? AND revoked = 0 AND expires_at > ? AND uses < max_uses`, o.Invite, o.To, a.directCode, time.Now().Unix()).Scan(&role)
		if err != nil || role == "owner" {
			return errors.New("invitación inválida o vencida")
		}
		if _, err = tx.Exec("UPDATE channel_invitation SET uses = uses + 1 WHERE code = ? AND channel_code = ?", o.Invite, o.To); err != nil {
			return err
		}
	}
	if _, err = tx.Exec("INSERT INTO channel_membership(channel_code, user_code, public_key, role_id) VALUES (?, ?, ?, ?)", o.To, o.From, o.Public, role); err != nil {
		return err
	}
	if role != "member" {
		if config.Assignments == nil {
			config.Assignments = make(map[string]string)
		}
		config.Assignments[o.From] = role
		raw, err := json.Marshal(config)
		if err != nil {
			return err
		}
		if _, err = tx.Exec("UPDATE channel_admin_config SET settings = ? WHERE channel_code = ? AND owner_code = ?", string(raw), o.To, a.directCode); err != nil {
			return err
		}
	}
	if _, err = tx.Exec("INSERT INTO channel_admin_activity(channel_code, actor_code, action, result) VALUES (?, ?, 'Admitió miembro', 'confirmado')", o.To, a.directCode); err != nil {
		return err
	}
	return tx.Commit()
}

func (a *App) authorizeChannelOffer(raw, from string) (string, bool) {
	a.mu.Lock()
	target := a.myCode
	a.mu.Unlock()
	if strings.HasPrefix(raw, signedChannelOffer) {
		offer, err := verifyChannelOffer(raw, from, target)
		if err != nil || a.admitChannelOffer(offer) != nil {
			return "", false
		}
		return offer.SDP, true
	}
	if _, err := a.loadChannelAdministration(target); err != sql.ErrNoRows {
		return "", false
	}
	return raw, true
}

type ChannelMemberAccess struct {
	Code   string `json:"code"`
	Role   string `json:"role"`
	Status string `json:"status"`
}

func (a *App) ListChannelMembers(channel string) ([]ChannelMemberAccess, error) {
	if _, ok := a.adminOwner(channel); !ok {
		return nil, errors.New("acceso denegado")
	}
	rows, err := a.db.Query("SELECT user_code, role_id, status FROM channel_membership WHERE channel_code = ? ORDER BY user_code", channel)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var members []ChannelMemberAccess
	for rows.Next() {
		var member ChannelMemberAccess
		if err := rows.Scan(&member.Code, &member.Role, &member.Status); err != nil {
			return nil, err
		}
		members = append(members, member)
	}
	return members, rows.Err()
}

func (a *App) SetChannelMemberAccess(channel, code, status string) error {
	owner, ok := a.adminOwner(channel)
	if !ok || code == owner || !friendCodePattern.MatchString(code) || (status != "active" && status != "removed" && status != "blocked") {
		return errors.New("operación no autorizada")
	}
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.Exec("UPDATE channel_membership SET status = ? WHERE channel_code = ? AND user_code = ?", status, channel, code)
	if err != nil {
		return err
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return errors.New("miembro no encontrado")
	}
	if _, err = tx.Exec("INSERT INTO channel_admin_activity(channel_code, actor_code, action, result) VALUES (?, ?, ?, 'confirmado')", channel, owner, "Cambió acceso de "+code+" a "+status); err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	if status != "active" {
		a.mu.Lock()
		_, connected := a.peers[code]
		a.mu.Unlock()
		if connected && a.ctx != nil {
			a.removePeer(code)
		}
	}
	return nil
}
