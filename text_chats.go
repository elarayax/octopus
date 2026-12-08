package main

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
)

const generalTextChat = "text-general"

type textChatSettings struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Permissions []string `json:"permissions"`
}

func (a *App) ownsTextChats(channel string) bool {
	return channel == "LOCAL" || (channel != "" && channel == a.GetPersonalChannelCode())
}

func (a *App) GetTextChats(channel string) (string, error) {
	if a.db == nil || !a.ownsTextChats(channel) {
		return "[]", nil
	}
	var settings string
	err := a.db.QueryRow(`SELECT COALESCE((SELECT settings FROM text_chat_catalog WHERE channel_code = ?), '[]')`, channel).Scan(&settings)
	return settings, err
}

func (a *App) SaveTextChats(channel, settings string) error {
	if a.db == nil || !a.ownsTextChats(channel) {
		return errors.New("solo el propietario puede editar los chats")
	}
	var chats []textChatSettings
	if err := json.Unmarshal([]byte(settings), &chats); err != nil {
		return err
	}
	ids := make(map[string]bool, len(chats))
	for _, chat := range chats {
		if chat.ID == "" || ids[chat.ID] || strings.TrimSpace(chat.Name) == "" {
			return errors.New("la configuración contiene un chat inválido")
		}
		ids[chat.ID] = true
	}
	if !ids[generalTextChat] {
		return errors.New("el canal necesita un chat general")
	}
	_, err := a.db.Exec(`INSERT INTO text_chat_catalog(channel_code, settings) VALUES (?, ?)
		ON CONFLICT(channel_code) DO UPDATE SET settings = excluded.settings`, channel, settings)
	return err
}

func (a *App) localTextChat(channel, chatID string) (textChatSettings, error) {
	settings, err := a.GetTextChats(channel)
	if err != nil {
		return textChatSettings{}, err
	}
	var chats []textChatSettings
	if err := json.Unmarshal([]byte(settings), &chats); err != nil {
		return textChatSettings{}, err
	}
	for _, chat := range chats {
		if chat.ID == chatID && chat.ID != generalTextChat {
			return chat, nil
		}
	}
	return textChatSettings{}, errors.New("el chat local no está disponible")
}

func (a *App) GetLocalTextHistory(channel, chatID string) ([]Message, error) {
	if _, err := a.localTextChat(channel, chatID); err != nil {
		return nil, err
	}
	rows, err := a.db.Query(`SELECT id, sender, body, kind, strftime('%Y-%m-%d %H:%M:%S', created_at), edited
		FROM text_chat_message WHERE channel_code = ? AND chat_id = ? ORDER BY id`, channel, chatID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var messages []Message
	for rows.Next() {
		message := Message{Own: true}
		var body string
		if err := rows.Scan(&message.ID, &message.Sender, &body, &message.Kind, &message.Time, &message.Edited); err != nil {
			return nil, err
		}
		setMessageContent(&message, body)
		messages = append(messages, message)
	}
	return messages, rows.Err()
}

func (a *App) SendLocalChatAttachment(channel, chatID, name, encoded string, image bool) error {
	chat, err := a.localTextChat(channel, chatID)
	if err != nil {
		return err
	}
	permission := "Adjuntar archivos"
	if image {
		permission = "Enviar imágenes"
		if strings.HasPrefix(encoded, "R0lGOD") {
			permission = "Enviar GIF"
		}
	}
	if !slices.Contains(chat.Permissions, permission) {
		return errors.New("este chat no admite ese tipo de adjunto")
	}
	kind, body, err := prepareChatAttachment(name, encoded, image)
	if err != nil {
		return err
	}
	_, err = a.db.Exec(`INSERT INTO text_chat_message(channel_code, chat_id, sender, body, kind)
		VALUES (?, ?, ?, ?, ?)`, channel, chatID, a.GetUsername(), body, kind)
	return err
}

func (a *App) SendLocalText(channel, chatID, body string) error {
	chat, err := a.localTextChat(channel, chatID)
	if err != nil {
		return err
	}
	for _, permission := range chat.Permissions {
		if permission == "Enviar texto" && strings.TrimSpace(body) != "" {
			_, err = a.db.Exec(`INSERT INTO text_chat_message(channel_code, chat_id, sender, body)
				VALUES (?, ?, ?, ?)`, channel, chatID, a.GetUsername(), body)
			return err
		}
	}
	return errors.New("este chat no admite mensajes de texto")
}
