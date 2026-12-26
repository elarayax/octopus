package main

import (
	"encoding/base64"
	"encoding/json"
	"os"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// SendImageFromDialog abre el selector de archivos, optimiza la imagen a WebP
// (animado si es GIF) y la envía como mensaje de chat a todos los peers.
// Devuelve "Enviado", "" si se canceló, o el error correspondiente.
func (a *App) SendImageFromDialog() string {
	channelID, channelCode := a.activeChannel()
	if channelID == 0 {
		return "Error: no hay un canal activo"
	}
	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Enviar imagen al chat",
		Filters: []runtime.FileFilter{
			{DisplayName: "Imágenes (PNG, JPG, GIF, WebP)", Pattern: "*.png;*.jpg;*.jpeg;*.gif;*.webp"},
		},
	})
	if err != nil || path == "" {
		return ""
	}

	data, err := os.ReadFile(path)
	if err != nil {
		return "Error: no se pudo leer el archivo"
	}

	optimized, err := processImage(data, chatImageMaxDim, chatImageMaxBytes)
	if err != nil {
		return "Error: " + err.Error()
	}

	a.mu.Lock()
	currentUser := a.username
	code := a.myCode
	a.mu.Unlock()
	sessions := a.sessionsForChannel(channelCode)

	if len(sessions) == 0 {
		return "Error: No hay ningún peer conectado actualmente"
	}

	b64 := base64.StdEncoding.EncodeToString(optimized)
	msgID := newMsgID()
	pkt := Packet{Type: "image", Room: channelCode, Sender: currentUser, Code: code, Image: b64, MsgID: msgID}
	raw, err := json.Marshal(pkt)
	if err != nil {
		return "Error codificando imagen"
	}

	if _, err := a.saveMessageFull(channelID, currentUser, b64, "image", "", msgID, ""); err != nil {
		return "Error guardando la imagen localmente: " + err.Error()
	}
	sent := 0
	for _, s := range sessions {
		if s.dc != nil && s.dc.ReadyState() == webrtc.DataChannelStateOpen {
			if err := s.dc.SendText(string(raw)); err == nil {
				sent++
			}
		}
	}

	if sent == 0 {
		if err := a.removeUnsentMessage(channelID, msgID); err != nil {
			return "Error: no se pudo enviar ni retirar la copia local: " + err.Error()
		}
		return "Error: No se pudo enviar la imagen a los peers conectados"
	}

	// Mostrar la imagen ya guardada en el historial local.
	runtime.EventsEmit(a.ctx, "receive_message", Message{
		ChannelCode: channelCode,
		Sender:      currentUser,
		Kind:        "image",
		Image:       "data:image/webp;base64," + b64,
		ID:          msgID,
	})
	return "Enviado"
}
