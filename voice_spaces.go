package main

import (
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type VoiceSpace struct {
	ID          string              `json:"id"`
	Name        string              `json:"name"`
	Icon        string              `json:"icon"`
	Limit       int                 `json:"limit"`
	Access      string              `json:"access"`
	Users       []string            `json:"users,omitempty"`
	Locked      bool                `json:"locked,omitempty"`
	Roles       []string            `json:"roles,omitempty"`
	Permissions []string            `json:"permissions,omitempty"`
	Overrides   map[string][]string `json:"overrides,omitempty"`
}

const defaultVoiceCapacity = 6

type voiceReservation struct {
	channel string
	space   string
	expires time.Time
}

func (a *App) GetVoiceSpaces() []VoiceSpace {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.voiceCatalogs[a.currentChannelCodeLocked()]
}

func (a *App) UpdateVoiceSpaces(channel string, spaces []VoiceSpace) {
	if channel == "" || (channel != "LOCAL" && channel != a.directCode) {
		return
	}
	for _, space := range spaces {
		if space.Limit < 1 || space.Limit > 10 {
			return
		}
	}
	a.mu.Lock()
	if a.voiceCatalogs == nil {
		a.voiceCatalogs = make(map[string][]VoiceSpace)
	}
	a.voiceCatalogs[channel] = spaces
	host := a.isHost && channel == a.myCode
	var peers []string
	var excluded []string
	if host {
		for id := range a.peers {
			peers = append(peers, id)
			member := a.voicePeers[id]
			if member.Room == channel && member.VoiceSpace != "" && !a.voiceSpacePermitsLocked(channel, member.VoiceSpace, id) {
				excluded = append(excluded, id)
			}
		}
	}
	a.mu.Unlock()
	for _, id := range excluded {
		_ = a.ModerateMember(channel, id, "disconnect", "")
	}
	for _, id := range peers {
		a.sendVoiceSpaces(id)
	}
}

func (space VoiceSpace) permits(code string) bool {
	if space.Access == "Público" {
		return true
	}
	for _, user := range space.Users {
		if user == code {
			return true
		}
	}
	return false
}

func (a *App) sendVoiceSpaces(remoteID string) {
	a.mu.Lock()
	session := a.peers[remoteID]
	if !a.isHost || session == nil {
		a.mu.Unlock()
		return
	}
	channel := a.myCode
	ch := session.dc
	spaces := make([]VoiceSpace, 0)
	catalog, configured := a.voiceCatalogs[channel]
	if !configured {
		catalog = []VoiceSpace{{Name: "Canal de voz", Icon: "♪", Limit: defaultVoiceCapacity, Access: "Público"}}
	}
	for _, space := range catalog {
		space.Locked = !a.voicePermits(channel, space, remoteID, "Conectarse")
		if space.Locked && (space.Access == "Oculto" || space.Access == "Privado") {
			continue
		}
		space.Users = nil
		spaces = append(spaces, space)
	}
	a.mu.Unlock()
	data, err := json.Marshal(spaces)
	if err == nil {
		sendVoicePresence(ch, Packet{Type: "voice_spaces", Room: channel, Text: string(data)})
	}
}

func (a *App) voiceAdmissionLocked(channel, space, code string) string {
	limit := defaultVoiceCapacity
	if space != "" {
		limit = 0
		for _, candidate := range a.voiceCatalogs[channel] {
			if candidate.ID == space && (code == a.myCode || a.voicePermits(channel, candidate, code, "Conectarse")) {
				limit = candidate.Limit
				break
			}
		}
	}
	if limit < 1 {
		return "Esta sala no está disponible para ti."
	}
	count := 0
	if code != a.myCode && a.voiceRoomCode == channel && a.voiceSpace == space {
		count++
	}
	for id, member := range a.voicePeers {
		if id != code && (member.Room == channel || member.Room == "") && member.VoiceSpace == space {
			count++
		}
	}
	for id, reservation := range a.voiceReservations {
		if time.Now().After(reservation.expires) {
			delete(a.voiceReservations, id)
		} else if id != code && reservation.channel == channel && reservation.space == space &&
			!a.peerInSpaceLocked(id, channel, space) {
			count++
		}
	}
	if count >= limit {
		return "La sala está llena."
	}
	return ""
}

func (a *App) JoinVoiceSpace(channel, space string) error {
	personal := a.GetPersonalChannelCode()
	a.mu.Lock()
	if channel == "" || channel != a.currentChannelCodeLocked() {
		a.mu.Unlock()
		return errors.New("El canal activo cambió.")
	}
	if channel == "LOCAL" || channel == personal {
		message := a.voiceAdmissionLocked(channel, space, a.myCode)
		var previous Packet
		var previousChannels []*webrtc.DataChannel
		if message == "" {
			if a.voiceRoomCode == channel && a.voiceSpace != space {
				previous = a.voiceAnnouncementLocked("voice_leave", channel)
				previousChannels = a.voiceAnnouncementChannelsLocked(channel)
			}
			a.setVoiceSpaceLocked(channel, space)
		}
		a.mu.Unlock()
		if message != "" {
			return errors.New(message)
		}
		for _, ch := range previousChannels {
			sendVoicePresence(ch, previous)
		}
		a.publishVoicePresence()
		return nil
	}
	session := a.peers[channel]
	if session == nil {
		a.mu.Unlock()
		return errors.New("Conéctate al anfitrión para entrar a la sala.")
	}
	reply := make(chan string, 1)
	token := strconv.FormatInt(time.Now().UnixNano(), 36)
	a.voiceJoinReply = reply
	a.voiceJoinToken = token
	ch := session.dc
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		if a.voiceJoinReply == reply {
			a.voiceJoinReply = nil
			a.voiceJoinToken = ""
		}
		a.mu.Unlock()
	}()
	sendVoicePresence(ch, Packet{Type: "voice_space_enter", Room: channel, VoiceSpace: space, Kind: token})
	select {
	case message := <-reply:
		if message != "" {
			return errors.New(message)
		}
	case <-time.After(4 * time.Second):
		return errors.New("El anfitrión no respondió a la solicitud de voz.")
	}
	a.mu.Lock()
	if channel != a.currentChannelCodeLocked() {
		a.mu.Unlock()
		return errors.New("El canal activo cambió.")
	}
	a.setVoiceSpaceLocked(channel, space)
	a.mu.Unlock()
	a.publishVoicePresence()
	return nil
}

func (a *App) setVoiceSpaceLocked(channel, space string) {
	a.voiceRoomID, a.voiceRoomCode, a.voiceSpace = a.currentChannelID, channel, space
}

func (a *App) publishVoicePresence() {
	a.mu.Lock()
	packet := a.voiceAnnouncementLocked("voice_join", a.voiceRoomCode)
	channels := a.voiceAnnouncementChannelsLocked(packet.Room)
	a.mu.Unlock()
	for _, ch := range channels {
		sendVoicePresence(ch, packet)
	}
}

func (a *App) handleVoiceSpacePacket(remoteID string, packet Packet) bool {
	switch packet.Type {
	case "voice_spaces":
		var spaces []VoiceSpace
		if remoteID != packet.Room || json.Unmarshal([]byte(packet.Text), &spaces) != nil {
			return true
		}
		a.mu.Lock()
		if a.voiceCatalogs == nil {
			a.voiceCatalogs = make(map[string][]VoiceSpace)
		}
		a.voiceCatalogs[remoteID] = spaces
		a.mu.Unlock()
		runtime.EventsEmit(a.ctx, "voice_spaces_updated")
	case "voice_space_enter":
		a.mu.Lock()
		session := a.peers[remoteID]
		if !a.isHost || packet.Room != a.myCode || session == nil {
			a.mu.Unlock()
			return true
		}
		response := a.voiceAdmissionLocked(packet.Room, packet.VoiceSpace, remoteID)
		if response == "" {
			if a.voiceReservations == nil {
				a.voiceReservations = make(map[string]voiceReservation)
			}
			a.voiceReservations[remoteID] = voiceReservation{packet.Room, packet.VoiceSpace, time.Now().Add(5 * time.Second)}
		}
		ch := session.dc
		a.mu.Unlock()
		sendVoicePresence(ch, Packet{Type: "voice_space_reply", Room: packet.Room, Text: response, Kind: packet.Kind})
	case "voice_space_reply":
		a.mu.Lock()
		if remoteID == packet.Room && remoteID == a.currentChannelCodeLocked() && a.voiceJoinReply != nil && packet.Kind == a.voiceJoinToken {
			select {
			case a.voiceJoinReply <- packet.Text:
			default:
			}
		}
		a.mu.Unlock()
	default:
		return false
	}
	return true
}

func (a *App) peerInSpaceLocked(code, channel, space string) bool {
	member, ok := a.voicePeers[code]
	return ok && (member.Room == channel || member.Room == "") && member.VoiceSpace == space
}

func (a *App) voiceSpacePermitsLocked(channel, space, code string) bool {
	if space == "" {
		return true
	}
	for _, candidate := range a.voiceCatalogs[channel] {
		if candidate.ID == space {
			return a.voicePermits(channel, candidate, code, "")
		}
	}
	return false
}

func (a *App) voiceSpaceVisibleLocked(channel, space, code string) bool {
	if space == "" {
		return true
	}
	for _, candidate := range a.voiceCatalogs[channel] {
		if candidate.ID == space {
			return a.voicePermits(channel, candidate, code, "") || candidate.Access == "Visible con acceso restringido"
		}
	}
	return false
}

func (a *App) receiveVoicePresence(remoteID string, packet Packet) {
	a.mu.Lock()
	host := a.isHost && (packet.Room == a.myCode || packet.Room == "")
	var previous Packet
	var usedReservation bool
	var moderatedPeer *webrtc.DataChannel
	if host {
		packet.Room, packet.Code = a.myCode, remoteID
		previous = a.voicePeers[remoteID]
		restriction := a.voiceRestrictions[remoteID]
		packet.AdminMuted, packet.AdminDeafened = restriction.muted, restriction.deafened
		admitted := a.peerInSpaceLocked(remoteID, packet.Room, packet.VoiceSpace)
		if reserved, ok := a.voiceReservations[remoteID]; ok && packet.Type == "voice_join" &&
			reserved.channel == packet.Room && reserved.space == packet.VoiceSpace && time.Now().Before(reserved.expires) {
			admitted = true
			usedReservation = true
		}
		if !admitted && (packet.Type != "voice_join" || packet.VoiceSpace != "" || a.voiceAdmissionLocked(packet.Room, "", remoteID) != "") {
			a.mu.Unlock()
			return
		}
		if packet.Type == "voice_join" && previous.Type == "" && (packet.AdminMuted || packet.AdminDeafened) {
			if session := a.peers[remoteID]; session != nil {
				moderatedPeer = session.dc
			}
		}
	} else if remoteID != packet.Room && !(packet.Room == "" && packet.VoiceSpace == "") {
		a.mu.Unlock()
		return
	}
	var recipients, previousRecipients []*webrtc.DataChannel
	if host {
		for id, session := range a.peers {
			if id == remoteID {
				continue
			}
			if a.voiceSpaceVisibleLocked(packet.Room, packet.VoiceSpace, id) {
				recipients = append(recipients, session.dc)
			} else if previous.Type != "" && previous.VoiceSpace != packet.VoiceSpace &&
				a.voiceSpaceVisibleLocked(packet.Room, previous.VoiceSpace, id) {
				previousRecipients = append(previousRecipients, session.dc)
			}
		}
	}
	a.mu.Unlock()
	a.handlePacket(remoteID, packet)
	if moderatedPeer != nil {
		instruction := packet
		instruction.Type, instruction.Kind = "voice_moderation", "mute"
		sendVoicePresence(moderatedPeer, instruction)
	}
	if usedReservation {
		a.mu.Lock()
		delete(a.voiceReservations, remoteID)
		a.mu.Unlock()
	}
	for _, ch := range recipients {
		sendVoicePresence(ch, packet)
	}
	previous.Type = "voice_leave"
	for _, ch := range previousRecipients {
		sendVoicePresence(ch, previous)
	}
}
