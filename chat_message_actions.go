package main

import (
	"database/sql"
	"errors"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

func (a *App) receiveOwnChatMessage(sender, kind, body string) {
	msg := Message{Sender: sender, Kind: kind, Own: true}
	if a.db != nil {
		_, _ = a.db.Exec(`INSERT OR IGNORE INTO usuario (id, nombre) VALUES (?, ?)`, sender, sender)
		result, err := a.db.Exec(`INSERT INTO mensaje (contenido, tipo, id_canal, id_usuario, local_author)
			VALUES (?, ?, ?, ?, 1)`, body, kind, a.currentChannelID, sender)
		if err == nil {
			msg.ID, _ = result.LastInsertId()
		}
	}
	setMessageContent(&msg, body)
	runtime.EventsEmit(a.ctx, "receive_message", msg)
}

func (a *App) ChangeOwnChatMessage(channel, chatID string, id int64, action, text string) error {
	if a.db == nil || id <= 0 || (action != "edit" && action != "delete") {
		return errors.New("el mensaje no está disponible")
	}
	if action == "edit" && strings.TrimSpace(text) == "" {
		return errors.New("escribe el texto del mensaje")
	}
	var result sql.Result
	var err error
	if chatID != generalTextChat {
		if _, err := a.localTextChat(channel, chatID); err != nil {
			return err
		}
		if action == "edit" {
			result, err = a.db.Exec(`UPDATE text_chat_message SET body = ?, edited = 1
				WHERE channel_code = ? AND chat_id = ? AND id = ? AND kind = 'text'`, text, channel, chatID, id)
		} else {
			result, err = a.db.Exec(`DELETE FROM text_chat_message
				WHERE channel_code = ? AND chat_id = ? AND id = ?`, channel, chatID, id)
		}
	} else if action == "edit" {
		result, err = a.db.Exec(`UPDATE mensaje SET local_edit = ?
			WHERE id_canal = (SELECT id FROM canal WHERE codigo = ?) AND id = ?
			AND local_author = 1 AND local_deleted = 0 AND tipo = 'text'`, text, channel, id)
	} else {
		result, err = a.db.Exec(`UPDATE mensaje SET local_deleted = 1
			WHERE id_canal = (SELECT id FROM canal WHERE codigo = ?) AND id = ?
			AND local_author = 1 AND local_deleted = 0`, channel, id)
	}
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err == nil && count == 0 {
		return errors.New("el mensaje no se puede modificar")
	}
	return err
}
