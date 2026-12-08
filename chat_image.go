package main

import (
	"encoding/base64"
	"os"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// SendImageFromDialog abre el selector de archivos, optimiza la imagen a WebP
// (animado si es GIF) y la envía como mensaje de chat a todos los peers.
// Devuelve "Enviado", "" si se canceló, o el error correspondiente.
func (a *App) SendImageFromDialog() string {
	channel := a.GetCurrentChannelCode()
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

	return a.sendChatImage(channel, data)
}

func (a *App) sendChatImage(channel string, data []byte) string {
	optimized, err := processImage(data, chatImageMaxDim, chatImageMaxBytes)
	if err != nil {
		return "Error: " + err.Error()
	}

	b64 := base64.StdEncoding.EncodeToString(optimized)
	return a.broadcastChatAttachment(channel, Packet{Type: "image", Image: b64}, b64)
}
