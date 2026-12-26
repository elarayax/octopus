package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const channelHistoryPageBytes = 1500 * 1024
const channelHistoryFragmentBytes = 512 * 1024
const maxChannelHistoryBytes = 32 * 1024 * 1024

type channelHistoryMessage struct {
	UID    string `json:"uid,omitempty"`
	Sender string `json:"sender"`
	Body   string `json:"body"`
	Kind   string `json:"kind"`
	Time   string `json:"time"`
}

type channelHistoryAssembly struct {
	data          bytes.Buffer
	next          int
	parts         int
	after, cursor int64
}

func newChannelMessageID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return ""
	}
	return hex.EncodeToString(b[:])
}

func legacyChannelMessageID(m channelHistoryMessage, count map[string]int, scope string) string {
	m.UID = ""
	raw, _ := json.Marshal(m)
	hash := sha256.Sum256(raw)
	key := scope + ":" + hex.EncodeToString(hash[:])
	count[key]++
	return fmt.Sprintf("legacy-%x-%d", hash, count[key])
}

// Los mensajes anteriores al identificador compartido reciben una huella estable.
func backfillChannelMessageIDs(db *sql.DB) error {
	rows, err := db.Query(`SELECT id,id_canal,id_usuario,contenido,COALESCE(tipo,'text'),COALESCE(strftime('%Y-%m-%d %H:%M:%S',creado_en),'')
		FROM mensaje WHERE uid IS NULL OR uid = '' ORDER BY id`)
	if err != nil {
		return err
	}
	type update struct {
		id  int64
		uid string
	}
	var updates []update
	count := map[string]int{}
	for rows.Next() {
		var id, channel int64
		var m channelHistoryMessage
		if err = rows.Scan(&id, &channel, &m.Sender, &m.Body, &m.Kind, &m.Time); err != nil {
			rows.Close()
			return err
		}
		updates = append(updates, update{id, legacyChannelMessageID(m, count, fmt.Sprint(channel))})
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, u := range updates {
		if _, err = tx.Exec("UPDATE mensaje SET uid = ? WHERE id = ?", u.uid, u.id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (a *App) peerChannel(peer string) string {
	a.mu.Lock()
	defer a.mu.Unlock()
	if s := a.peers[peer]; s != nil {
		return s.channelCode
	}
	return ""
}

func (a *App) channelHistoryID(code string) int {
	if a.db == nil || code == "" {
		return 0
	}
	var id int
	_ = a.db.QueryRow("SELECT id FROM canal WHERE codigo = ?", code).Scan(&id)
	return id
}

func (a *App) exportChannelHistoryPage(id int, after int64) (string, int64, error) {
	if a.db == nil || id == 0 || after < 0 {
		return "", 0, fmt.Errorf("canal inválido")
	}
	rows, err := a.db.Query(`SELECT id, COALESCE(uid,''), id_usuario, COALESCE(local_edit,contenido), tipo,
		strftime('%Y-%m-%d %H:%M:%S', creado_en) FROM mensaje
		WHERE id_canal = ? AND id > ? AND local_deleted = 0 ORDER BY id LIMIT 501`, id, after)
	if err != nil {
		return "", 0, err
	}
	defer rows.Close()
	msgs := []channelHistoryMessage{}
	var last, next int64
	size := 2
	for rows.Next() {
		var m channelHistoryMessage
		var row int64
		if err := rows.Scan(&row, &m.UID, &m.Sender, &m.Body, &m.Kind, &m.Time); err != nil {
			return "", 0, err
		}
		raw, _ := json.Marshal(m)
		escaped, _ := json.Marshal(string(raw))
		if len(msgs) > 0 && (len(msgs) >= 500 || size+len(escaped) > channelHistoryPageBytes) {
			next = last
			break
		}
		if len(escaped) > maxChannelHistoryBytes {
			return "", 0, fmt.Errorf("mensaje demasiado grande")
		}
		size += len(escaped)
		last = row
		msgs = append(msgs, m)
	}
	if err := rows.Err(); err != nil {
		return "", 0, err
	}
	raw, err := json.Marshal(msgs)
	return string(raw), next, err
}

func (a *App) mergeChannelHistory(id int, raw string) (int, error) {
	if a.db == nil || id == 0 || len(raw) > maxChannelHistoryBytes {
		return 0, fmt.Errorf("historial inválido")
	}
	var msgs []channelHistoryMessage
	if err := json.Unmarshal([]byte(raw), &msgs); err != nil {
		return 0, err
	}
	tx, err := a.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	added := 0
	legacyCount := map[string]int{}
	for _, m := range msgs {
		if m.Sender == "" || m.Time == "" || (m.Kind != "text" && m.Kind != "image" && m.Kind != "file") {
			continue
		}
		if m.Kind == "file" {
			if f, _ := decodeChatAttachment(m.Body); f == nil {
				continue
			}
		}
		if m.UID == "" {
			// Los clientes antiguos no envían identificador. Una huella estable permite reintentos.
			m.UID = legacyChannelMessageID(m, legacyCount, "")
		}
		if len(m.UID) > 100 {
			continue
		}
		if _, err = tx.Exec("INSERT OR IGNORE INTO usuario(id,nombre) VALUES (?,?)", m.Sender, m.Sender); err != nil {
			return added, err
		}
		res, err := tx.Exec(`INSERT OR IGNORE INTO mensaje(contenido,tipo,id_canal,id_usuario,creado_en,uid)
			VALUES (?,?,?,?,?,?)`, m.Body, m.Kind, id, m.Sender, m.Time, m.UID)
		if err != nil {
			return added, err
		}
		n, _ := res.RowsAffected()
		added += int(n)
	}
	return added, tx.Commit()
}

func (a *App) handleChannelHistoryPacket(peer string, pkt Packet) {
	a.mu.Lock()
	s := a.peers[peer]
	a.mu.Unlock()
	if s == nil || s.dc == nil || s.channelCode == "" || (pkt.Room != "" && pkt.Room != s.channelCode) {
		return
	}
	id := a.channelHistoryID(s.channelCode)
	if id == 0 {
		return
	}
	send := func(p Packet) error {
		raw, err := json.Marshal(p)
		if err != nil {
			return err
		}
		if s.dc.ReadyState() != webrtc.DataChannelStateOpen {
			return fmt.Errorf("canal cerrado")
		}
		return s.dc.SendText(string(raw))
	}
	if pkt.Type == "history_req" {
		if pkt.HistoryAfter < 0 {
			return
		}
		after := pkt.HistoryAfter
		if !pkt.HistoryPaging {
			after = 0
		}
		history, next, err := a.exportChannelHistoryPage(id, after)
		if err != nil {
			return
		}
		reply := Packet{Type: "history", Room: s.channelCode, History: history, HistoryPaging: pkt.HistoryPaging, HistoryAfter: after, HistoryNext: next}
		raw, _ := json.Marshal(reply)
		if len(raw) > channelHistoryPageBytes+4096 {
			if !pkt.HistoryPaging {
				return
			}
			reply.HistoryParts = (len(history) + channelHistoryFragmentBytes - 1) / channelHistoryFragmentBytes
			for i := 0; i < reply.HistoryParts; i++ {
				end := (i + 1) * channelHistoryFragmentBytes
				if end > len(history) {
					end = len(history)
				}
				reply.HistoryPart = i
				reply.History = base64.StdEncoding.EncodeToString([]byte(history[i*channelHistoryFragmentBytes : end]))
				if send(reply) != nil {
					return
				}
			}
		} else {
			_ = send(reply)
		}
		return
	}
	if pkt.HistoryAfter < 0 || pkt.HistoryNext < 0 || (pkt.HistoryNext != 0 && pkt.HistoryNext <= pkt.HistoryAfter) {
		return
	}
	history := pkt.History
	if pkt.HistoryParts > 0 {
		s.historyMu.Lock()
		state := &s.historyAssembly
		if pkt.HistoryPart == 0 {
			*state = channelHistoryAssembly{parts: pkt.HistoryParts, after: pkt.HistoryAfter, cursor: pkt.HistoryNext}
		}
		if pkt.HistoryParts > 64 || pkt.HistoryPart != state.next || pkt.HistoryParts != state.parts || pkt.HistoryAfter != state.after || pkt.HistoryNext != state.cursor {
			*state = channelHistoryAssembly{}
			s.historyMu.Unlock()
			return
		}
		data, err := base64.StdEncoding.DecodeString(pkt.History)
		if err != nil || state.data.Len()+len(data) > maxChannelHistoryBytes {
			*state = channelHistoryAssembly{}
			s.historyMu.Unlock()
			return
		}
		_, _ = state.data.Write(data)
		state.next++
		if state.next != state.parts {
			s.historyMu.Unlock()
			return
		}
		history = state.data.String()
		*state = channelHistoryAssembly{}
		s.historyMu.Unlock()
	}
	added, err := a.mergeChannelHistory(id, history)
	if err != nil {
		fmt.Printf("Error sincronizando historial: %v\n", err)
		return
	}
	if added > 0 && a.ctx != nil {
		runtime.EventsEmit(a.ctx, "history_synced", added, s.channelCode)
	}
	if pkt.HistoryPaging && pkt.HistoryNext > 0 {
		_ = send(Packet{Type: "history_req", Room: s.channelCode, HistoryPaging: true, HistoryAfter: pkt.HistoryNext})
	}
}

func (a *App) receiveScopedChannelMessage(peer string, pkt Packet, kind, body string) {
	code := a.peerChannel(peer)
	if code == "" || (pkt.Room != "" && pkt.Room != code) || a.db == nil {
		return
	}
	id := a.channelHistoryID(code)
	if id == 0 || pkt.Sender == "" {
		return
	}
	uid := pkt.MsgID
	if uid == "" || len(uid) > 100 {
		uid = newChannelMessageID()
	}
	_, err := a.db.Exec("INSERT OR IGNORE INTO usuario(id,nombre) VALUES (?,?)", pkt.Sender, pkt.Sender)
	if err != nil {
		return
	}
	result, err := a.db.Exec(`INSERT OR IGNORE INTO mensaje(contenido,tipo,id_canal,id_usuario,uid)
		VALUES (?,?,?,?,?)`, body, kind, id, pkt.Sender, uid)
	if err != nil {
		return
	}
	n, _ := result.RowsAffected()
	if n == 0 {
		return
	}
	msg := Message{Sender: pkt.Sender, Kind: kind, ChannelCode: code}
	msg.ID, _ = result.LastInsertId()
	setMessageContent(&msg, body)
	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "receive_message", msg)
	}
}
