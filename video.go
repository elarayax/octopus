package main

import (
	"encoding/json"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// maxVideoBuffered es cuánto video puede quedar pendiente antes de descartar
// el frame nuevo. 16 KB son ~1 frame de cámara o una fracción de uno de
// pantalla.
//
// Por qué: el audio y el video comparten la misma asociación SCTP, y los
// envíos de pion se encolan sin límite. Si el video se acumula, la voz queda
// detrás de él (head-of-line blocking) y llega tarde. El video tolera perder
// frames; una conversación no tolera esperar. Al descartar, el video se
// auto-regula a la velocidad real del enlace y deja hueco a la voz.
const maxVideoBuffered = 16 * 1024

// SendVideo envía un frame JPEG (base64) por el canal "video".
// kind: "cam" (cámara) o "screen" (pantalla compartida); ambos usan el mismo canal.
func (a *App) SendVideo(kind, frameB64 string) string {
	a.mu.Lock()
	room, space := a.voiceRoomCode, a.voiceSpace
	if a.voiceRoomID == 0 || a.voiceRoomID != a.currentChannelID || room == "" {
		a.mu.Unlock()
		return "Fuera de llamada"
	}
	currentUser, code := a.username, a.myCode
	channels := a.voiceMediaChannelsLocked(room, space, "", true)
	a.mu.Unlock()

	if len(channels) == 0 {
		return "No peers"
	}

	if kind != "screen" {
		kind = "" // cámara: sin campo, compatible con versiones anteriores
	}
	data, err := json.Marshal(Packet{Type: "video", Sender: currentUser, Code: code, Room: room, VoiceSpace: space, Video: frameB64, Kind: kind})
	if err != nil {
		return "Error"
	}

	sendVideoFrame(channels, string(data))
	return "OK"
}

func (a *App) receiveVideo(remoteID string, packet Packet) {
	listening, channels := a.routeVoiceMedia(remoteID, &packet, true)
	if listening {
		runtime.EventsEmit(a.ctx, "receive_video", packet.Sender, packet.Video, packet.Kind, packet.Code)
	}
	if len(channels) > 0 {
		if data, err := json.Marshal(packet); err == nil {
			sendVideoFrame(channels, string(data))
		}
	}
}

func sendVideoFrame(channels []*webrtc.DataChannel, data string) {
	for _, ch := range channels {
		if ch != nil && ch.ReadyState() == webrtc.DataChannelStateOpen && ch.BufferedAmount() <= maxVideoBuffered {
			_ = ch.SendText(data)
		}
	}
}
