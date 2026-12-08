package main

import (
	"encoding/json"
	"strconv"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type AudioPrefs struct {
	MicGain      float64 `json:"micGain"`
	PlaybackGain float64 `json:"playbackGain"`
}

// SetAudioPrefs persiste los volúmenes configurados en la UI
func (a *App) SetAudioPrefs(micGain, playbackGain float64) {
	a.saveSetting("mic_gain", strconv.FormatFloat(micGain, 'f', -1, 64))
	a.saveSetting("playback_gain", strconv.FormatFloat(playbackGain, 'f', -1, 64))
}

// GetAudioPrefs devuelve los volúmenes guardados (1.0 = 100% por defecto)
func (a *App) GetAudioPrefs() AudioPrefs {
	prefs := AudioPrefs{MicGain: 1, PlaybackGain: 1}
	if v, err := strconv.ParseFloat(a.getSetting("mic_gain"), 64); err == nil {
		prefs.MicGain = v
	}
	if v, err := strconv.ParseFloat(a.getSetting("playback_gain"), 64); err == nil {
		prefs.PlaybackGain = v
	}
	return prefs
}

func (a *App) SendAudio(audioB64 string) string {
	a.mu.Lock()
	currentUser := a.username
	code := a.myCode
	channel, space := a.voiceRoomCode, a.voiceSpace
	if a.voiceRoomID == 0 || a.voiceRoomID != a.currentChannelID {
		a.mu.Unlock()
		return "Fuera de llamada"
	}
	channels := a.voiceMediaChannelsLocked(channel, space, "", false)
	a.mu.Unlock()

	if len(channels) == 0 {
		return "No peers"
	}

	pkt := Packet{
		Type:   "audio",
		Sender: currentUser,
		Code:   code,
		Audio:  audioB64,
		Room:   channel, VoiceSpace: space,
	}

	data, err := json.Marshal(pkt)
	if err != nil {
		return "Error"
	}

	for _, ch := range channels {
		_ = ch.SendText(string(data))
	}

	return "OK"
}

func (a *App) receiveVoiceAudio(remoteID string, packet Packet) {
	listening, channels := a.routeVoiceMedia(remoteID, &packet, false)
	if listening {
		runtime.EventsEmit(a.ctx, "receive_audio", packet.Audio, packet.Code)
	}
	if len(channels) == 0 {
		return
	}
	data, err := json.Marshal(packet)
	if err != nil {
		return
	}
	raw := string(data)
	for _, ch := range channels {
		_ = ch.SendText(raw)
	}
}

func (a *App) voiceMediaChannelsLocked(channel, space, sender string, video bool) []*webrtc.DataChannel {
	var channels []*webrtc.DataChannel
	for id, session := range a.peers {
		if id == sender || (id != channel && !(a.isHost && a.myCode == channel &&
			a.peerInSpaceLocked(id, channel, space) && a.voiceSpacePermitsLocked(channel, space, id))) {
			continue
		}
		if !video && a.isHost && channel == a.myCode && a.voicePeers[id].AdminDeafened {
			continue
		}
		ch := session.dca
		if video {
			ch = session.dcv
		} else if ch == nil || ch.ReadyState() != webrtc.DataChannelStateOpen {
			ch = session.dc
		}
		if ch != nil && ch.ReadyState() == webrtc.DataChannelStateOpen {
			channels = append(channels, ch)
		}
	}
	return channels
}

func (a *App) routeVoiceMedia(remoteID string, packet *Packet, video bool) (bool, []*webrtc.DataChannel) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if packet.Room == "" && packet.VoiceSpace == "" {
		packet.Room = remoteID
		if a.isHost {
			packet.Room = a.myCode
		}
	}
	listening := a.voiceRoomID != 0 && a.voiceRoomID == a.currentChannelID &&
		a.voiceRoomCode == packet.Room && a.voiceSpace == packet.VoiceSpace
	if a.isHost && packet.Room == a.myCode {
		if !a.peerInSpaceLocked(remoteID, packet.Room, packet.VoiceSpace) ||
			!a.voiceSpacePermitsLocked(packet.Room, packet.VoiceSpace, remoteID) {
			return false, nil
		}
		member := a.voicePeers[remoteID]
		if !video && (member.AdminMuted || member.AdminDeafened) {
			return false, nil
		}
		packet.Code = remoteID
		return listening, a.voiceMediaChannelsLocked(packet.Room, packet.VoiceSpace, remoteID, video)
	}
	return listening && remoteID == packet.Room, nil
}
