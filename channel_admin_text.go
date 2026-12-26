package main

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type adminTextRequest struct {
	Chat string `json:"chat"`
	Body string `json:"body"`
	Kind string `json:"kind"`
}

func (a *App) adminTextAllowed(channel, chat, peer, permission string) bool {
	config, err := a.loadChannelAdministration(channel)
	if err != nil {
		return false
	}
	for _, room := range config.Text {
		if room.ID == chat {
			return config.permits(room, peer, a.directCode, permission)
		}
	}
	return false
}

func (a *App) sendAdminTextCatalog(peer string) {
	a.mu.Lock()
	channel, host := a.myCode, a.isHost
	session := a.peers[peer]
	a.mu.Unlock()
	if !host || session == nil || session.dc == nil {
		return
	}
	config, err := a.loadChannelAdministration(channel)
	if err != nil {
		return
	}
	var rooms []AdminSpace
	for _, room := range config.Text {
		if config.permits(room, peer, a.directCode, "Leer mensajes") || room.Access == "Visible con acceso restringido" {
			var effective []string
			for _, permission := range room.Permissions {
				if config.permits(room, peer, a.directCode, permission) {
					effective = append(effective, permission)
				}
			}
			room.Users, room.Roles, room.Overrides = "", nil, nil
			room.Permissions = effective
			rooms = append(rooms, room)
		}
	}
	raw, _ := json.Marshal(rooms)
	sendVoicePresence(session.dc, Packet{Type: "admin_text_catalog", Room: channel, Text: string(raw)})
}

func (a *App) publishAdminTextCatalog(channel string) {
	a.mu.Lock()
	var peers []string
	if a.isHost && a.myCode == channel {
		for peer := range a.peers {
			peers = append(peers, peer)
		}
	}
	a.mu.Unlock()
	for _, peer := range peers {
		a.sendAdminTextCatalog(peer)
	}
}

func (a *App) requestAdminText(channel, operation string, request adminTextRequest) (string, error) {
	a.mu.Lock()
	session := a.peers[channel]
	if session == nil || session.dc == nil || session.dc.ReadyState() != webrtc.DataChannelStateOpen || channel != a.currentChannelCodeLocked() {
		a.mu.Unlock()
		return "", errors.New("conéctate al anfitrión del canal")
	}
	if a.adminTextReplies == nil {
		a.adminTextReplies = make(map[string]chan string)
	}
	id, reply := directToken(), make(chan string, 1)
	a.adminTextReplies[channel+":"+id] = reply
	ch := session.dc
	a.mu.Unlock()
	defer func() { a.mu.Lock(); delete(a.adminTextReplies, channel+":"+id); a.mu.Unlock() }()
	raw, _ := json.Marshal(request)
	sendVoicePresence(ch, Packet{Type: operation, Room: channel, Kind: id, Text: string(raw)})
	select {
	case response := <-reply:
		var result struct {
			Data  string `json:"data"`
			Error string `json:"error"`
		}
		if json.Unmarshal([]byte(response), &result) != nil {
			return "", errors.New("respuesta inválida")
		}
		if result.Error != "" {
			return "", errors.New(result.Error)
		}
		return result.Data, nil
	case <-time.After(8 * time.Second):
		return "", errors.New("el anfitrión no respondió")
	}
}

func (a *App) handleAdminTextPacket(peer string, ch *webrtc.DataChannel, packet Packet) bool {
	switch packet.Type {
	case "admin_text_catalog", "admin_text_reply":
		a.mu.Lock()
		session := a.peers[peer]
		valid := session != nil && session.dc == ch && peer == packet.Room && peer == a.currentChannelCodeLocked()
		if valid && packet.Type == "admin_text_catalog" && json.Valid([]byte(packet.Text)) {
			if a.adminTextCatalogs == nil {
				a.adminTextCatalogs = make(map[string]string)
			}
			a.adminTextCatalogs[peer] = packet.Text
		}
		if valid && packet.Type == "admin_text_reply" {
			if reply := a.adminTextReplies[peer+":"+packet.Kind]; reply != nil {
				select {
				case reply <- packet.Text:
				default:
				}
			}
		}
		a.mu.Unlock()
		if valid && packet.Type == "admin_text_catalog" && a.ctx != nil {
			runtime.EventsEmit(a.ctx, "admin_text_updated", peer)
		}
		return true
	case "admin_text_history", "admin_text_send":
		a.mu.Lock()
		session := a.peers[peer]
		valid := a.isHost && a.myCode == packet.Room && session != nil && session.dc == ch
		a.mu.Unlock()
		if !valid || !validDirectToken(packet.Kind) {
			return true
		}
		go func() {
			var req adminTextRequest
			data, failure := "", ""
			if json.Unmarshal([]byte(packet.Text), &req) != nil || req.Chat == "" ||
				!a.adminTextAllowed(packet.Room, req.Chat, peer, "Leer mensajes") {
				failure = "acceso al chat denegado"
			} else if packet.Type == "admin_text_history" {
				messages, err := a.localAdminTextHistory(packet.Room, req.Chat, peer)
				if err != nil {
					failure = err.Error()
				} else {
					raw, _ := json.Marshal(messages)
					data = string(raw)
				}
			} else {
				permission := "Enviar texto"
				if req.Kind == "image" {
					permission = "Enviar imágenes"
				}
				if req.Kind == "file" {
					permission = "Adjuntar archivos"
				}
				if (req.Kind != "text" && req.Kind != "image" && req.Kind != "file") ||
					!a.adminTextAllowed(packet.Room, req.Chat, peer, permission) ||
					!validDirectPacket(directPacket{Token: directToken(), Kind: req.Kind, Body: req.Body}) {
					failure = "envío no autorizado o contenido inválido"
				} else if err := a.insertAdminText(packet.Room, req.Chat, peer, peer, req.Kind, req.Body); err != nil {
					failure = err.Error()
				} else {
					a.notifyAdminTextChanged(packet.Room)
				}
			}
			raw, _ := json.Marshal(map[string]string{"data": data, "error": failure})
			sendVoicePresence(ch, Packet{Type: "admin_text_reply", Room: packet.Room, Kind: packet.Kind, Text: string(raw)})
		}()
		return true
	case "admin_text_changed":
		a.mu.Lock()
		session := a.peers[peer]
		valid := session != nil && session.dc == ch && peer == packet.Room && peer == a.currentChannelCodeLocked()
		a.mu.Unlock()
		if valid && a.ctx != nil {
			runtime.EventsEmit(a.ctx, "admin_text_updated", peer)
		}
		return true
	}
	return false
}

func (a *App) notifyAdminTextChanged(channel string) {
	a.mu.Lock()
	var channels []*webrtc.DataChannel
	if a.isHost && a.myCode == channel {
		for _, session := range a.peers {
			channels = append(channels, session.dc)
		}
	}
	a.mu.Unlock()
	for _, ch := range channels {
		sendVoicePresence(ch, Packet{Type: "admin_text_changed", Room: channel})
	}
}

func (a *App) insertAdminText(channel, chat, author, name, kind, body string) error {
	_, err := a.db.Exec("INSERT INTO text_chat_message(channel_code, chat_id, author_code, sender, kind, body) VALUES (?, ?, ?, ?, ?, ?)", channel, chat, author, name, kind, body)
	return err
}

func (a *App) localAdminTextHistory(channel, chat, viewer string) ([]Message, error) {
	var messages []Message
	if chat == generalTextChat {
		legacy, err := a.db.Query(`SELECT m.id, u.nombre, m.contenido, m.tipo, strftime('%Y-%m-%d %H:%M:%S', m.creado_en)
			FROM mensaje m JOIN canal c ON c.id = m.id_canal JOIN usuario u ON u.id = m.id_usuario
			WHERE c.codigo = ? AND m.local_deleted = 0 ORDER BY m.id`, channel)
		if err != nil {
			return nil, err
		}
		for legacy.Next() {
			var m Message
			var body string
			if err := legacy.Scan(&m.ID, &m.Sender, &body, &m.Kind, &m.Time); err != nil {
				legacy.Close()
				return nil, err
			}
			m.ID = -m.ID
			setMessageContent(&m, body)
			messages = append(messages, m)
		}
		legacy.Close()
	}
	rows, err := a.db.Query("SELECT id, sender, author_code, body, kind, strftime('%Y-%m-%d %H:%M:%S', created_at), edited FROM text_chat_message WHERE channel_code = ? AND chat_id = ? ORDER BY id", channel, chat)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var m Message
		var author, body string
		if err := rows.Scan(&m.ID, &m.Sender, &author, &body, &m.Kind, &m.Time, &m.Edited); err != nil {
			return nil, err
		}
		m.Own = author == viewer || (author == "" && viewer == a.directCode)
		setMessageContent(&m, body)
		messages = append(messages, m)
	}
	return messages, rows.Err()
}

func (a *App) remoteTextCatalog(channel string) string {
	a.mu.Lock()
	defer a.mu.Unlock()
	if value := a.adminTextCatalogs[channel]; strings.TrimSpace(value) != "" {
		return value
	}
	return "[]"
}
