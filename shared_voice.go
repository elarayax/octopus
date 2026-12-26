package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/pion/webrtc/v4"
)

var voiceRoomID = regexp.MustCompile(`^[A-Z0-9]{6}/[a-zA-Z0-9_-]{0,80}$`)

type sharedVoiceReply struct {
	host, space, request string
	result               chan string
}

type sharedVoiceAccess struct {
	ServerURL string `json:"server_url"`
	Token     string `json:"participant_token"`
	Error     string `json:"error,omitempty"`
}

func (a *App) RequestSharedVoiceAccess(channel, space string) (string, error) {
	personal := a.GetPersonalChannelCode()
	if space == "general" || !voiceRoomID.MatchString(channel+"/"+space) {
		return "", errors.New("La sala de voz no es válida.")
	}
	if channel == personal {
		if os.Getenv("OCTOPUS_VOICE_ISSUER_KEY") == "" {
			return "", nil
		}
		return encodeVoiceAccess(a.issueSharedVoice(channel, space, personal, a.GetUsername()))
	}

	a.mu.Lock()
	session := a.peers[channel]
	if channel != a.currentChannelCodeLocked() || session == nil || session.dc == nil ||
		session.dc.ReadyState() != webrtc.DataChannelStateOpen {
		a.mu.Unlock()
		return "", errors.New("Conéctate al canal del anfitrión antes de entrar a voz.")
	}
	reply := &sharedVoiceReply{channel, space, strconv.FormatInt(time.Now().UnixNano(), 36), make(chan string, 1)}
	a.sharedVoiceReply = reply
	ch := session.dc
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		if a.sharedVoiceReply == reply {
			a.sharedVoiceReply = nil
		}
		a.mu.Unlock()
	}()
	sendVoicePresence(ch, Packet{Type: "livekit_request", Room: channel, VoiceSpace: space, Kind: reply.request})
	select {
	case raw := <-reply.result:
		var access sharedVoiceAccess
		if json.Unmarshal([]byte(raw), &access) != nil {
			return "", errors.New("El anfitrión devolvió un permiso de voz inválido.")
		}
		return encodeVoiceAccess(access)
	case <-time.After(8 * time.Second):
		return "", errors.New("El anfitrión no respondió a la solicitud de voz.")
	}
}

func encodeVoiceAccess(access sharedVoiceAccess) (string, error) {
	if access.Error != "" {
		return "", errors.New(access.Error)
	}
	raw, err := json.Marshal(access)
	return string(raw), err
}

func (a *App) handleSharedVoicePacket(remoteID string, ch *webrtc.DataChannel, packet Packet) bool {
	switch packet.Type {
	case "livekit_reply":
		a.mu.Lock()
		reply := a.sharedVoiceReply
		session := a.peers[remoteID]
		if reply != nil && session != nil && session.dc == ch && remoteID == packet.Room &&
			remoteID == reply.host && a.currentChannelCodeLocked() == remoteID &&
			reply.space == packet.VoiceSpace && reply.request == packet.Kind {
			select {
			case reply.result <- packet.Text:
			default:
			}
		}
		a.mu.Unlock()
	case "livekit_request":
		a.mu.Lock()
		session := a.peers[remoteID]
		authorized := a.isHost && a.myCode == packet.Room && session != nil && session.dc == ch
		if authorized {
			authorized = time.Since(session.lastVoiceRequest) >= time.Second
			if authorized {
				session.lastVoiceRequest = time.Now()
			}
		}
		a.mu.Unlock()
		if authorized && packet.VoiceSpace != "general" && voiceRoomID.MatchString(packet.Room+"/"+packet.VoiceSpace) && len(packet.Kind) <= 24 {
			go func() {
				access := a.issueSharedVoice(packet.Room, packet.VoiceSpace, remoteID, remoteID)
				raw, _ := json.Marshal(access)
				sendVoicePresence(ch, Packet{Type: "livekit_reply", Room: packet.Room, VoiceSpace: packet.VoiceSpace, Kind: packet.Kind, Text: string(raw)})
			}()
		}
	default:
		return false
	}
	return true
}

func (a *App) issueSharedVoice(channel, space, identity, name string) sharedVoiceAccess {
	a.mu.Lock()
	limit := 0
	mic, screen, camera := false, false, false
	if !a.isHost || a.myCode != channel || (identity != channel && a.peers[identity] == nil) {
		a.mu.Unlock()
		return sharedVoiceAccess{Error: "El anfitrión debe iniciar el servidor del canal."}
	}
	if space == "" {
		limit = defaultVoiceCapacity
	}
	for _, room := range a.voiceCatalogs[channel] {
		if room.ID == space {
			limit = 0
			if identity == channel || a.voicePermits(channel, room, identity, "Conectarse") {
				limit = room.Limit
				mic = identity == channel || a.voicePermits(channel, room, identity, "Usar micrófono")
				screen = identity == channel || a.voicePermits(channel, room, identity, "Compartir pantalla")
				camera = identity == channel || a.voicePermits(channel, room, identity, "Compartir cámara")
			}
			break
		}
	}
	if space == "" && limit == defaultVoiceCapacity && len(a.voiceCatalogs[channel]) == 0 {
		mic, screen, camera = true, true, true
	}
	a.mu.Unlock()
	if limit < 1 {
		return sharedVoiceAccess{Error: "Esta sala no está disponible para ti."}
	}
	key := os.Getenv("OCTOPUS_VOICE_ISSUER_KEY")
	if key == "" {
		return sharedVoiceAccess{Error: "El anfitrión todavía debe configurar el servicio de voz compartido."}
	}
	if space == "" {
		space = "general"
	}
	body, _ := json.Marshal(map[string]any{
		"room": "octopus-beta-" + channel + "-" + space, "identity": identity, "name": name, "limit": limit,
		"microphone": mic, "screen": screen, "camera": camera,
	})
	failure := sharedVoiceAccess{Error: "No se pudo contactar al servicio de voz del anfitrión."}
	request, err := http.NewRequest(http.MethodPost, "http://127.0.0.1:7892/token", bytes.NewReader(body))
	if err != nil {
		return failure
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	response, err := client.Do(request)
	if err != nil {
		return failure
	}
	defer response.Body.Close()
	var access sharedVoiceAccess
	if response.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(response.Body, 8192)).Decode(&access) != nil ||
		!strings.HasPrefix(access.ServerURL, "wss://") || access.Token == "" {
		return failure
	}
	return access
}
