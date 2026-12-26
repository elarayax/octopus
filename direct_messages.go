package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const directSignalPrefix = "octopus-direct:"
const directLabel = "octopus-direct-v1"

type DirectMessage struct {
	Message
	Peer      string `json:"peer"`
	Pending   bool   `json:"pending"`
	Delivered bool   `json:"delivered"`
	Read      bool   `json:"read"`
	Failed    bool   `json:"failed"`
	Seen      bool   `json:"seen"`
}

type directPacket struct {
	Token  string `json:"token"`
	Ack    bool   `json:"ack,omitempty"`
	Sender string `json:"sender,omitempty"`
	Kind   string `json:"kind,omitempty"`
	Body   string `json:"body,omitempty"`
}

type directSignal struct {
	Token string
	SDP   webrtc.SessionDescription
}

type directSession struct {
	token string
	pc    *webrtc.PeerConnection
}

func directToken() string {
	var value [16]byte
	_, _ = rand.Read(value[:])
	return base64.RawURLEncoding.EncodeToString(value[:])
}

func validDirectToken(token string) bool {
	data, err := base64.RawURLEncoding.DecodeString(token)
	return err == nil && len(data) == 16
}

func (a *App) knownDirectPeer(peer string) bool {
	if a.db == nil || len(peer) != 6 || peer == a.directCode {
		return false
	}
	var known bool
	err := a.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM miembro WHERE codigo = ?
		UNION ALL SELECT 1 FROM friend_contact WHERE peer = ? AND status = 'accepted')`, peer, peer).Scan(&known)
	return err == nil && known
}

func (a *App) directChanged() {
	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "direct_messages_changed")
	}
}

func (a *App) QueueDirectText(peer, body string) error {
	body = strings.TrimSpace(body)
	if body == "" || len(body) > 64*1024 {
		return errors.New("escribe un mensaje de hasta 64 KiB")
	}
	return a.queueDirect(peer, "text", body)
}

func (a *App) QueueDirectAttachment(peer, name, encoded string, image bool) error {
	kind, body, err := prepareChatAttachment(name, encoded, image)
	if err != nil {
		return err
	}
	return a.queueDirect(peer, kind, body)
}

func (a *App) queueDirect(peer, kind, body string) error {
	if !a.knownDirectPeer(peer) {
		return errors.New("el contacto no está disponible")
	}
	result, err := a.db.Exec(`INSERT INTO direct_message(peer, token, own, sender, kind, body)
		SELECT ?, ?, 1, ?, ?, ? WHERE NOT EXISTS
		(SELECT 1 FROM friend_contact WHERE peer = ? AND status = 'blocked')`, peer, directToken(), a.GetUsername(), kind, body, peer)
	if err == nil {
		if count, err := result.RowsAffected(); err != nil || count == 0 {
			return errors.New("el contacto está bloqueado")
		}
		a.directChanged()
		if a.ctx != nil {
			go a.connectDirect(peer)
		}
	}
	return err
}

func (a *App) GetDirectUnread() (map[string]int, error) {
	counts := make(map[string]int)
	if a.db == nil {
		return counts, nil
	}
	rows, err := a.db.Query("SELECT peer, COUNT(*) FROM direct_message WHERE own = 0 AND seen = 0 AND kind NOT LIKE 'friend_%' GROUP BY peer")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var peer string
		var count int
		if err := rows.Scan(&peer, &count); err != nil {
			return nil, err
		}
		counts[peer] = count
	}
	return counts, rows.Err()
}

// OpenDirectHistory devuelve el historial sin modificar su estado de lectura.
func (a *App) OpenDirectHistory(peer string) ([]DirectMessage, error) {
	return a.openDirectHistory(peer, -1)
}

// OpenDirectHistoryPage devuelve los últimos mensajes en orden cronológico.
func (a *App) OpenDirectHistoryPage(peer string, limit int) ([]DirectMessage, error) {
	if limit < 1 || limit > 100000 {
		return nil, errors.New("límite de historial inválido")
	}
	return a.openDirectHistory(peer, limit)
}

func (a *App) openDirectHistory(peer string, limit int) ([]DirectMessage, error) {
	if !a.knownDirectPeer(peer) {
		return nil, errors.New("el contacto no está disponible")
	}
	rows, err := a.db.Query(`SELECT id, peer, own, delivered, read_by_peer, send_failed, seen, sender, kind, body, created_at
		FROM direct_message WHERE peer = ? AND kind IN ('text','image','file') ORDER BY id DESC LIMIT ?`, peer, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var history []DirectMessage
	for rows.Next() {
		var message DirectMessage
		var delivered bool
		var body string
		if err := rows.Scan(&message.ID, &message.Peer, &message.Own, &delivered, &message.Read, &message.Failed, &message.Seen, &message.Sender, &message.Kind, &body, &message.Time); err != nil {
			return nil, err
		}
		message.Delivered = message.Own && delivered
		message.Read = message.Own && message.Read
		message.Failed = message.Own && !delivered && message.Failed
		message.Pending = message.Own && !delivered
		setMessageContent(&message.Message, body)
		history = append(history, message)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i, j := 0, len(history)-1; i < j; i, j = i+1, j-1 {
		history[i], history[j] = history[j], history[i]
	}
	return history, nil
}

// MarkDirectRead is called only for incoming messages actually visible in the conversation.
func (a *App) MarkDirectRead(peer string, ids []int64) error {
	if !a.knownDirectPeer(peer) || len(ids) == 0 || len(ids) > 500 {
		return errors.New("selección de mensajes inválida")
	}
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	changed := false
	for _, id := range ids {
		var token string
		err := tx.QueryRow(`SELECT token FROM direct_message WHERE id = ? AND peer = ? AND own = 0 AND seen = 0 AND kind IN ('text','image','file')`, id, peer).Scan(&token)
		if err != nil {
			continue
		}
		if _, err = tx.Exec(`UPDATE direct_message SET seen = 1 WHERE id = ?`, id); err != nil {
			return err
		}
		if _, err = tx.Exec(`INSERT INTO direct_message(peer, token, own, sender, kind, body) VALUES (?, ?, 1, '', 'receipt_read', ?)`, peer, directToken(), token); err != nil {
			return err
		}
		changed = true
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if changed {
		a.directChanged()
		if a.ctx != nil {
			go a.connectDirect(peer)
		}
	}
	return nil
}

func (a *App) RetryDirectMessage(peer string, id int64) error {
	if !a.knownDirectPeer(peer) {
		return errors.New("el contacto no está disponible")
	}
	result, err := a.db.Exec(`UPDATE direct_message SET send_failed = 0 WHERE peer = ? AND id = ? AND own = 1 AND delivered = 0 AND kind IN ('text','image','file')`, peer, id)
	if err != nil {
		return err
	}
	if count, _ := result.RowsAffected(); count == 0 {
		return errors.New("el mensaje ya no está pendiente")
	}
	a.directChanged()
	if a.ctx != nil {
		go a.connectDirect(peer)
	}
	return nil
}

func (a *App) pollDirectOutbox(ctx context.Context) {
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			rows, err := a.db.Query(`SELECT DISTINCT peer FROM direct_message WHERE own = 1 AND delivered = 0
				AND peer NOT IN (SELECT peer FROM friend_contact WHERE status = 'blocked')`)
			if err != nil {
				continue
			}
			var pending []string
			for rows.Next() {
				var peer string
				if rows.Scan(&peer) == nil {
					pending = append(pending, peer)
				}
			}
			rows.Close()
			for _, peer := range pending {
				go a.connectDirect(peer)
			}
		}
	}
}

func (a *App) connectDirect(peer string) {
	pc, err := newPeerConnection()
	if err != nil {
		return
	}
	defer pc.Close()
	session := &directSession{token: directToken(), pc: pc}
	a.mu.Lock()
	if a.directSessions[peer] != nil {
		a.mu.Unlock()
		return
	}
	a.directSessions[peer] = session
	a.mu.Unlock()
	defer func() {
		// Unacknowledged messages remain in the outbox for the next attempt.
		result, err := a.db.Exec(`UPDATE direct_message SET send_failed = 1 WHERE peer = ? AND own = 1 AND delivered = 0 AND send_failed = 0 AND kind IN ('text','image','file')`, peer)
		if err == nil {
			if count, _ := result.RowsAffected(); count > 0 {
				a.directChanged()
			}
		}
		a.mu.Lock()
		delete(a.directSessions, peer)
		a.mu.Unlock()
	}()
	dc, err := pc.CreateDataChannel(directLabel, nil)
	if err != nil {
		return
	}
	opened := make(chan struct{})
	acks := make(chan string, 1)
	dc.OnOpen(func() { close(opened) })
	dc.OnMessage(func(message webrtc.DataChannelMessage) {
		var ack directPacket
		if len(message.Data) > 256 || json.Unmarshal(message.Data, &ack) != nil || !ack.Ack {
			return
		}
		select {
		case acks <- ack.Token:
		default:
		}
	})
	offer, err := pc.CreateOffer(nil)
	if err != nil || a.sendDirectSignal(peer, "offer", session.token, pc, offer) != nil {
		return
	}
	select {
	case <-opened:
		a.deliverDirect(peer, dc, acks)
	case <-time.After(20 * time.Second):
	case <-a.ctx.Done():
	}
}

func (a *App) deliverDirect(peer string, dc *webrtc.DataChannel, acks <-chan string) {
	var done <-chan struct{}
	if a.ctx != nil {
		done = a.ctx.Done()
	}
	for dc.ReadyState() == webrtc.DataChannelStateOpen {
		var packet directPacket
		err := a.db.QueryRow(`SELECT token, sender, kind, body FROM direct_message
			WHERE peer = ? AND own = 1 AND delivered = 0
			AND peer NOT IN (SELECT peer FROM friend_contact WHERE status = 'blocked') ORDER BY id LIMIT 1`, peer).
			Scan(&packet.Token, &packet.Sender, &packet.Kind, &packet.Body)
		if err != nil {
			return
		}
		raw, err := json.Marshal(packet)
		if err != nil || dc.SendText(string(raw)) != nil {
			return
		}
		select {
		case token := <-acks:
			if token != packet.Token {
				return
			}
		case <-time.After(20 * time.Second):
			return
		case <-done:
			return
		}
		if _, err := a.db.Exec("UPDATE direct_message SET delivered = 1, send_failed = 0 WHERE peer = ? AND own = 1 AND token = ?", peer, packet.Token); err != nil {
			return
		}
		a.directChanged()
	}
}

func (a *App) sendDirectSignal(peer, kind, token string, pc *webrtc.PeerConnection, sdp webrtc.SessionDescription) error {
	gathered := webrtc.GatheringCompletePromise(pc)
	if err := pc.SetLocalDescription(sdp); err != nil {
		return err
	}
	select {
	case <-gathered:
	case <-time.After(5 * time.Second):
	case <-a.ctx.Done():
		return a.ctx.Err()
	}
	raw, err := json.Marshal(directSignal{Token: token, SDP: *pc.LocalDescription()})
	if err != nil {
		return err
	}
	return postSignal(a.directCode, peer, kind, directSignalPrefix+base64.StdEncoding.EncodeToString(raw))
}

func (a *App) routeDirectSignal(peer, kind, payload string) bool {
	if !strings.HasPrefix(payload, directSignalPrefix) {
		return false
	}
	if len(payload) > 128*1024 || !a.validFriendPeer(peer) {
		return true
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(payload, directSignalPrefix))
	var signal directSignal
	if err != nil || json.Unmarshal(raw, &signal) != nil || !validDirectToken(signal.Token) {
		return true
	}
	switch kind {
	case "offer":
		if signal.SDP.Type == webrtc.SDPTypeOffer {
			go a.answerDirect(peer, signal)
		}
	case "answer":
		a.mu.Lock()
		session := a.directSessions[peer]
		a.mu.Unlock()
		if signal.SDP.Type == webrtc.SDPTypeAnswer && session != nil && session.token == signal.Token && session.pc.RemoteDescription() == nil {
			_ = session.pc.SetRemoteDescription(signal.SDP)
		}
	}
	return true
}

func (a *App) answerDirect(peer string, signal directSignal) {
	pc, err := newPeerConnection()
	if err != nil {
		return
	}
	defer pc.Close()
	closed := make(chan struct{}, 1)
	didClose := func() {
		select {
		case closed <- struct{}{}:
		default:
		}
	}
	pc.OnConnectionStateChange(func(state webrtc.PeerConnectionState) {
		if state == webrtc.PeerConnectionStateClosed || state == webrtc.PeerConnectionStateFailed {
			didClose()
		}
	})
	pc.OnDataChannel(func(dc *webrtc.DataChannel) {
		if dc.Label() != directLabel {
			_ = dc.Close()
			return
		}
		dc.OnClose(didClose)
		dc.OnMessage(func(message webrtc.DataChannelMessage) {
			var packet directPacket
			if json.Unmarshal(message.Data, &packet) != nil || packet.Ack || !validDirectPacket(packet) {
				return
			}
			if a.storeDirectMessage(peer, packet) != nil {
				return
			}
			raw, _ := json.Marshal(directPacket{Token: packet.Token, Ack: true})
			_ = dc.SendText(string(raw))
		})
	})
	if pc.SetRemoteDescription(signal.SDP) != nil {
		return
	}
	answer, err := pc.CreateAnswer(nil)
	if err != nil || a.sendDirectSignal(peer, "answer", signal.Token, pc, answer) != nil {
		return
	}
	select {
	case <-closed:
	case <-time.After(2 * time.Minute):
	case <-a.ctx.Done():
	}
}

func (a *App) storeDirectMessage(peer string, packet directPacket) error {
	if packet.Kind == "receipt_read" {
		if !a.knownDirectPeer(peer) || !validDirectToken(packet.Body) {
			return errors.New("confirmación inválida")
		}
		result, err := a.db.Exec(`UPDATE direct_message SET delivered = 1, read_by_peer = 1, send_failed = 0 WHERE peer = ? AND own = 1 AND token = ? AND kind IN ('text','image','file')`, peer, packet.Body)
		if err != nil {
			return err
		}
		if count, _ := result.RowsAffected(); count == 0 {
			return errors.New("mensaje desconocido")
		}
		a.directChanged()
		return nil
	}
	friendAction := strings.HasPrefix(packet.Kind, "friend_")
	if !friendAction && !a.knownDirectPeer(peer) {
		return errors.New("el contacto no está disponible")
	}
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.Exec(`INSERT INTO direct_message(peer, token, own, delivered, sender, kind, body)
		SELECT ?, ?, 0, 1, ?, ?, ? WHERE NOT EXISTS
		(SELECT 1 FROM friend_contact WHERE peer = ? AND status = 'blocked')
		ON CONFLICT(peer, own, token) DO NOTHING`, peer, packet.Token, packet.Sender, packet.Kind, packet.Body, peer)
	if err != nil {
		return err
	}
	if inserted, _ := result.RowsAffected(); inserted > 0 {
		if friendAction {
			if err := applyFriendPacket(tx, peer, packet); err != nil {
				return err
			}
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		a.directChanged()
	} else {
		var exists bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM direct_message WHERE peer = ? AND own = 0 AND token = ?)`, peer, packet.Token).Scan(&exists); err != nil || !exists {
			return errors.New("el contacto está bloqueado")
		}
	}
	return nil
}

func validDirectPacket(packet directPacket) bool {
	if !validDirectToken(packet.Token) || len(packet.Sender) > 1024 {
		return false
	}
	switch packet.Kind {
	case "receipt_read":
		return validDirectToken(packet.Body)
	case "friend_request", "friend_accept", "friend_reject":
		return packet.Body == "" && len(strings.TrimSpace(packet.Sender)) <= 255
	case "text":
		return len(packet.Body) <= 64*1024 && strings.TrimSpace(packet.Body) != ""
	case "file":
		file, _ := decodeChatAttachment(packet.Body)
		return file != nil
	case "image":
		data, err := base64.StdEncoding.DecodeString(packet.Body)
		return err == nil && len(data) <= chatImageMaxBytes && len(data) >= 12 &&
			string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP"
	}
	return false
}
