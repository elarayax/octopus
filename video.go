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
	room := a.voiceRoomCode
	if a.voiceRoomID == 0 || a.voiceRoomID != a.currentChannelID || room == "" {
		a.mu.Unlock()
		return "Fuera de llamada"
	}
	currentUser, code := a.username, a.myCode
	channels := make([]*webrtc.DataChannel, 0, len(a.peers))
	for id, s := range a.peers {
		// El cliente envía al host para que lo retransmita. El host solo
		// envía a quienes anunciaron que entraron a voz.
		if id == room || (a.isHost && room == code && a.peerInVoiceLocked(id, room)) {
			channels = append(channels, s.dcv)
		}
	}
	a.mu.Unlock()

	if len(channels) == 0 {
		return "No peers"
	}

	if kind != "screen" {
		kind = "" // cámara: sin campo, compatible con versiones anteriores
	}
	data, err := json.Marshal(Packet{Type: "video", Sender: currentUser, Code: code, Room: room, Video: frameB64, Kind: kind})
	if err != nil {
		return "Error"
	}

	sendVideoFrame(channels, string(data))
	return "OK"
}

func (a *App) receiveVideo(remoteID string, packet Packet, data string) {
	a.mu.Lock()
	inVoice := a.voiceRoomID != 0 && a.voiceRoomID == a.currentChannelID
	listening := inVoice && remoteID == a.voiceRoomCode &&
		(packet.Room == "" || packet.Room == a.voiceRoomCode)
	var channels []*webrtc.DataChannel
	if a.isHost && (packet.Room == "" || packet.Room == a.myCode) {
		if !a.peerInVoiceLocked(remoteID, a.myCode) {
			a.mu.Unlock()
			return
		}
		listening = inVoice && a.voiceRoomCode == a.myCode
		for id, session := range a.peers {
			if id != remoteID && a.peerInVoiceLocked(id, a.myCode) {
				channels = append(channels, session.dcv)
			}
		}
	}
	a.mu.Unlock()

	if listening {
		runtime.EventsEmit(a.ctx, "receive_video", packet.Sender, packet.Video, packet.Kind, packet.Code)
	}
	sendVideoFrame(channels, data)
}

func sendVideoFrame(channels []*webrtc.DataChannel, data string) {
	for _, ch := range channels {
		if ch != nil && ch.ReadyState() == webrtc.DataChannelStateOpen && ch.BufferedAmount() <= maxVideoBuffered {
			_ = ch.SendText(data)
		}
	}
}
