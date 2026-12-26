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
	return channel == "LOCAL" || (channel != "" && channel == a.directCode)
}

func (a *App) GetTextChats(channel string) (string, error) {
	if a.db == nil || !a.ownsTextChats(channel) {
		return a.remoteTextCatalog(channel), nil
	}
	if config, err := a.loadChannelAdministration(channel); err == nil {
		raw, err := json.Marshal(config.Text)
		return string(raw), err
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
	if config, err := a.loadChannelAdministration(channel); err == nil {
		for _, room := range config.Text {
			if room.ID == chatID {
				return textChatSettings{ID: room.ID, Name: room.Name, Permissions: room.Permissions}, nil
			}
		}
		return textChatSettings{}, errors.New("el chat no está disponible")
	}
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
	if !a.ownsTextChats(channel) {
		raw, err := a.requestAdminText(channel, "admin_text_history", adminTextRequest{Chat: chatID})
		if err != nil {
			return nil, err
		}
		var messages []Message
		err = json.Unmarshal([]byte(raw), &messages)
		return messages, err
	}
	if _, err := a.localTextChat(channel, chatID); err != nil {
		return nil, err
	}
	return a.localAdminTextHistory(channel, chatID, a.directCode)
}

func (a *App) SendLocalChatAttachment(channel, chatID, name, encoded string, image bool) error {
	if !a.ownsTextChats(channel) {
		kind, body, err := prepareChatAttachment(name, encoded, image)
		if err != nil {
			return err
		}
		_, err = a.requestAdminText(channel, "admin_text_send", adminTextRequest{Chat: chatID, Kind: kind, Body: body})
		return err
	}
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
	err = a.insertAdminText(channel, chatID, a.directCode, a.GetUsername(), kind, body)
	if err == nil {
		a.notifyAdminTextChanged(channel)
	}
	return err
}

func (a *App) SendLocalText(channel, chatID, body string) error {
	if !a.ownsTextChats(channel) {
		_, err := a.requestAdminText(channel, "admin_text_send", adminTextRequest{Chat: chatID, Kind: "text", Body: body})
		return err
	}
	chat, err := a.localTextChat(channel, chatID)
	if err != nil {
		return err
	}
	for _, permission := range chat.Permissions {
		if permission == "Enviar texto" && strings.TrimSpace(body) != "" {
			err = a.insertAdminText(channel, chatID, a.directCode, a.GetUsername(), "text", body)
			if err == nil {
				a.notifyAdminTextChanged(channel)
			}
			return err
		}
	}
	return errors.New("este chat no admite mensajes de texto")
}
