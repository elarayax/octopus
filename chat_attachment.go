package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path"
	"strings"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const maxChatFileBytes = 2 * 1024 * 1024
const maxChatImageInputBytes = 16 * 1024 * 1024

type ChatAttachment struct {
	Name string `json:"name"`
	Data string `json:"data"`
}

func attachmentName(name string) string {
	name = path.Base(strings.ReplaceAll(name, "\\", "/"))
	name = strings.Trim(strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`<>:"|?*`, r) {
			return '_'
		}
		return r
	}, name), ". ")
	if name == "" || name == "/" || len(name) > 255 {
		return "adjunto"
	}
	return name
}

func decodeChatAttachment(body string) (*ChatAttachment, []byte) {
	if len(body) > base64.StdEncoding.EncodedLen(maxChatFileBytes)+2048 {
		return nil, nil
	}
	var file ChatAttachment
	if json.Unmarshal([]byte(body), &file) != nil {
		return nil, nil
	}
	data, err := base64.StdEncoding.DecodeString(file.Data)
	if err != nil || len(data) > maxChatFileBytes {
		return nil, nil
	}
	file.Name = attachmentName(file.Name)
	return &file, data
}

func prepareChatAttachment(name, encoded string, image bool) (string, string, error) {
	limit, sizeError := maxChatFileBytes, "el archivo supera el límite de 2 MiB"
	if image {
		limit, sizeError = maxChatImageInputBytes, "la imagen supera el límite de 16 MiB"
	}
	if len(encoded) > base64.StdEncoding.EncodedLen(limit) {
		return "", "", errors.New(sizeError)
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return "", "", errors.New("no se pudo leer el archivo adjunto")
	}
	if len(data) > limit {
		return "", "", errors.New(sizeError)
	}
	if image {
		optimized, err := processImage(data, chatImageMaxDim, chatImageMaxBytes)
		if err != nil {
			return "", "", err
		}
		return "image", base64.StdEncoding.EncodeToString(optimized), nil
	}
	body, err := json.Marshal(ChatAttachment{Name: attachmentName(name), Data: encoded})
	return "file", string(body), err
}

func (a *App) SendChatAttachment(channel, name, encoded string, image bool) string {
	kind, body, err := prepareChatAttachment(name, encoded, image)
	if err != nil {
		return err.Error()
	}
	pkt := Packet{Type: kind, Text: body}
	if kind == "image" {
		pkt.Text, pkt.Image = "", body
	}
	return a.broadcastChatAttachment(channel, pkt, body)
}

func (a *App) SaveChatAttachment(encoded string) string {
	file, data := decodeChatAttachment(encoded)
	if file == nil {
		return "Archivo adjunto inválido"
	}
	target, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title: "Guardar archivo compartido", DefaultFilename: file.Name,
	})
	if err != nil {
		return "No se pudo abrir el diálogo para guardar el archivo"
	}
	if target != "" && os.WriteFile(target, data, 0600) != nil {
		return "No se pudo guardar el archivo"
	}
	return ""
}

func (a *App) broadcastChatAttachment(channel string, packet Packet, body string) string {
	a.mu.Lock()
	defer a.mu.Unlock()
	if channel != a.currentChannelCodeLocked() {
		return "El canal cambió antes de enviar el archivo"
	}
	packet.Sender, packet.Code = a.username, a.myCode
	packet.Room, packet.MsgID = channel, newChannelMessageID()
	raw, err := json.Marshal(packet)
	if err != nil {
		return "No se pudo preparar el archivo adjunto"
	}
	sent, connected := false, false
	for _, session := range a.peers {
		if session.channelCode != channel {
			continue
		}
		if session.dc != nil && session.dc.ReadyState() == webrtc.DataChannelStateOpen {
			connected = true
			if session.dc.SendText(string(raw)) == nil {
				sent = true
			}
		}
	}
	if connected && !sent {
		return "No se pudo enviar el adjunto a los participantes"
	}
	a.receiveOwnChatMessage(packet.Sender, packet.Type, body, packet.MsgID, channel)
	return "Enviado"
}

func (a *App) receiveChatAttachment(sender, kind, body string) {
	a.saveMessageKind(sender, body, kind, "")
	msg := Message{Sender: sender, Kind: kind}
	setMessageContent(&msg, body)
	runtime.EventsEmit(a.ctx, "receive_message", msg)
}

func setMessageContent(msg *Message, body string) {
	switch msg.Kind {
	case "image":
		msg.Image = "data:image/webp;base64," + body
	case "file":
		msg.File, _ = decodeChatAttachment(body)
	default:
		msg.Text = body
	}
}
