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
	"sync/atomic"
	"time"

	"github.com/pion/webrtc/v4"
)

var voiceRoomID = regexp.MustCompile(`^[A-Z0-9]{6}/[a-zA-Z0-9_-]{0,80}$`)

type voiceRequest struct {
	host, space, replyType string
	channel                *webrtc.DataChannel
	result                 chan voiceResponse
}

type voiceResponse struct {
	text string
	err  error
}

var voiceRequestSequence atomic.Uint64

// Correlate replies independently so a second join cannot replace the first.
func (a *App) requestVoicePacket(host, space, requestType, replyType string, timeout time.Duration) (string, error) {
	a.mu.Lock()
	session := a.peers[host]
	if host != a.currentChannelCodeLocked() || session == nil || session.dc == nil || session.dc.ReadyState() != webrtc.DataChannelStateOpen {
		a.mu.Unlock()
		return "", errors.New("Conéctate al canal del anfitrión antes de entrar a voz.")
	}
	id := strconv.FormatUint(voiceRequestSequence.Add(1), 36)
	req := &voiceRequest{host: host, space: space, replyType: replyType, channel: session.dc, result: make(chan voiceResponse, 1)}
	if a.voiceRequests == nil {
		a.voiceRequests = make(map[string]*voiceRequest)
	}
	a.voiceRequests[id] = req
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		delete(a.voiceRequests, id)
		a.mu.Unlock()
	}()
	data, err := json.Marshal(Packet{Type: requestType, Room: host, VoiceSpace: space, Kind: id})
	if err != nil {
		return "", err
	}
	if err = req.channel.SendText(string(data)); err != nil {
		return "", errors.New("Se perdió la conexión con el anfitrión.")
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case response := <-req.result:
		return response.text, response.err
	case <-timer.C:
		return "", errors.New("El anfitrión no respondió a la solicitud de voz.")
	}
}

func (a *App) deliverVoiceReplyLocked(host string, ch *webrtc.DataChannel, packet Packet) {
	req := a.voiceRequests[packet.Kind]
	if req == nil || req.host != host || req.channel != ch || req.space != packet.VoiceSpace ||
		req.replyType != packet.Type || packet.Room != host || a.currentChannelCodeLocked() != host {
		return
	}
	select {
	case req.result <- voiceResponse{text: packet.Text}:
	default:
	}
}

func (a *App) cancelVoiceRequestsLocked(host string) {
	for _, req := range a.voiceRequests {
		if req.host == host {
			select {
			case req.result <- voiceResponse{err: errors.New("Se perdió la conexión con el anfitrión.")}:
			default:
			}
		}
	}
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

	raw, err := a.requestVoicePacket(channel, space, "livekit_request", "livekit_reply", 8*time.Second)
	if err != nil {
		return "", err
	}
	var access sharedVoiceAccess
	if json.Unmarshal([]byte(raw), &access) != nil {
		return "", errors.New("El anfitrión devolvió un permiso de voz inválido.")
	}
	return encodeVoiceAccess(access)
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
		a.deliverVoiceReplyLocked(remoteID, ch, packet)
		a.mu.Unlock()
	case "livekit_request":
		a.mu.Lock()
		session := a.peers[remoteID]
		isHostPeer := a.isHost && a.myCode == packet.Room && session != nil && session.dc == ch
		limited := false
		if isHostPeer {
			now := time.Now()
			recent := session.voiceRequestTimes[:0]
			for _, at := range session.voiceRequestTimes {
				if now.Sub(at) < time.Second {
					recent = append(recent, at)
				}
			}
			session.voiceRequestTimes = recent
			limited = len(recent) >= 4
			if !limited {
				session.voiceRequestTimes = append(recent, now)
			}
		}
		a.mu.Unlock()
		if limited {
			// A rapid repeat must receive a response instead of timing out.
			if len(packet.Kind) <= 24 && voiceRoomID.MatchString(packet.Room+"/"+packet.VoiceSpace) {
				raw, _ := json.Marshal(sharedVoiceAccess{Error: "Espera un momento antes de volver a solicitar acceso."})
				sendVoicePresence(ch, Packet{Type: "livekit_reply", Room: packet.Room, VoiceSpace: packet.VoiceSpace, Kind: packet.Kind, Text: string(raw)})
			}
		}
		if isHostPeer && !limited && packet.VoiceSpace != "general" && voiceRoomID.MatchString(packet.Room+"/"+packet.VoiceSpace) && len(packet.Kind) <= 24 {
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
