package main

import (
	"encoding/json"
	"errors"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type MemberRole struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
}

type voiceRestriction struct {
	muted, deafened bool
}

func (a *App) GetMemberRoles() map[string]MemberRole {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.memberRoles[a.currentChannelCodeLocked()]
}

func (a *App) UpdateMemberRoles(channel string, roles map[string]MemberRole) {
	a.mu.Lock()
	if !a.isHost || channel == "" || channel != a.myCode || channel != a.currentChannelCodeLocked() {
		a.mu.Unlock()
		return
	}
	if a.memberRoles == nil {
		a.memberRoles = make(map[string]map[string]MemberRole)
	}
	for code, role := range roles {
		if code == a.myCode || role.ID == "owner" {
			delete(roles, code)
		}
	}
	a.memberRoles[channel] = roles
	var channels []*webrtc.DataChannel
	for _, peer := range a.peers {
		channels = append(channels, peer.dc)
	}
	a.mu.Unlock()
	for _, ch := range channels {
		sendMemberRoles(ch, channel, roles)
	}
}

func (a *App) sendMemberRolesTo(ch *webrtc.DataChannel) {
	a.mu.Lock()
	host, channel := a.isHost, a.myCode
	roles := a.memberRoles[channel]
	a.mu.Unlock()
	if host {
		sendMemberRoles(ch, channel, roles)
	}
}

func sendMemberRoles(ch *webrtc.DataChannel, channel string, roles map[string]MemberRole) {
	if raw, err := json.Marshal(roles); err == nil {
		sendVoicePresence(ch, Packet{Type: "member_roles", Room: channel, Text: string(raw)})
	}
}

func (a *App) receiveMemberRoles(remoteID string, packet Packet) {
	var roles map[string]MemberRole
	if remoteID != packet.Room || json.Unmarshal([]byte(packet.Text), &roles) != nil {
		return
	}
	a.mu.Lock()
	if a.memberRoles == nil {
		a.memberRoles = make(map[string]map[string]MemberRole)
	}
	delete(roles, remoteID)
	for code, role := range roles {
		if role.ID == "owner" {
			delete(roles, code)
		}
	}
	a.memberRoles[remoteID] = roles
	a.mu.Unlock()
	runtime.EventsEmit(a.ctx, "member_roles_updated")
}

// ModerateMember is a local Wails action. Peers never submit administrative
// requests over the data channel.
func (a *App) ModerateMember(channel, target, action, destination string) error {
	a.mu.Lock()
	session := a.peers[target]
	if !a.isHost || channel == "" || channel != a.myCode || channel != a.currentChannelCodeLocked() ||
		target == a.myCode || session == nil || session.dc == nil || session.dc.ReadyState() != webrtc.DataChannelStateOpen {
		a.mu.Unlock()
		return errors.New("Solo el anfitrión puede administrar a un miembro conectado.")
	}
	if action == "kick" {
		a.mu.Unlock()
		a.removePeer(target)
		runtime.EventsEmit(a.ctx, "peer_disconnected", target)
		return nil
	}
	member, inVoice := a.voicePeers[target]
	if !inVoice || member.Room != channel {
		a.mu.Unlock()
		return errors.New("El miembro ya no está en voz.")
	}
	previous := member
	switch action {
	case "mute":
		member.AdminMuted = true
	case "unmute":
		member.AdminMuted = false
	case "deafen":
		member.AdminDeafened = true
	case "undeafen":
		member.AdminDeafened = false
	case "move":
		if message := a.voiceAdmissionLocked(channel, destination, target); message != "" {
			a.mu.Unlock()
			return errors.New(message)
		}
		member.VoiceSpace = destination
	case "disconnect":
		member.Type = "voice_leave"
	default:
		a.mu.Unlock()
		return errors.New("Acción de moderación desconocida.")
	}
	if a.voiceRestrictions == nil {
		a.voiceRestrictions = make(map[string]voiceRestriction)
	}
	if member.AdminMuted || member.AdminDeafened {
		a.voiceRestrictions[target] = voiceRestriction{member.AdminMuted, member.AdminDeafened}
	} else {
		delete(a.voiceRestrictions, target)
	}
	delete(a.voiceReservations, target)
	if member.Type == "voice_leave" {
		delete(a.voicePeers, target)
	} else {
		a.voicePeers[target] = member
	}
	var updated, removed []*webrtc.DataChannel
	for id, peer := range a.peers {
		if id == target {
			continue
		}
		if a.voiceSpaceVisibleLocked(channel, member.VoiceSpace, id) {
			updated = append(updated, peer.dc)
		} else if a.voiceSpaceVisibleLocked(channel, previous.VoiceSpace, id) {
			removed = append(removed, peer.dc)
		}
	}
	ch := session.dc
	a.mu.Unlock()

	instruction := member
	instruction.Type, instruction.Kind = "voice_moderation", action
	sendVoicePresence(ch, instruction)
	for _, recipient := range updated {
		sendVoicePresence(recipient, member)
	}
	previous.Type = "voice_leave"
	for _, recipient := range removed {
		sendVoicePresence(recipient, previous)
	}
	event := "voice_peer_updated"
	if action == "disconnect" {
		event = "voice_peer_left"
	}
	runtime.EventsEmit(a.ctx, event, target)
	return nil
}

func (a *App) receiveVoiceModeration(remoteID string, packet Packet) {
	a.mu.Lock()
	if remoteID == "" || remoteID != packet.Room || remoteID != a.voiceRoomCode ||
		packet.Code != a.myCode || a.voiceRoomID == 0 || a.voiceRoomID != a.currentChannelID {
		a.mu.Unlock()
		return
	}
	switch packet.Kind {
	case "move":
		a.voiceSpace = packet.VoiceSpace
	case "disconnect":
		a.voiceRoomID, a.voiceRoomCode, a.voiceSpace = 0, "", ""
	case "mute", "unmute", "deafen", "undeafen":
	default:
		a.mu.Unlock()
		return
	}
	a.mu.Unlock()
	runtime.EventsEmit(a.ctx, "voice_moderated", packet.Kind, packet.VoiceSpace, packet.AdminMuted, packet.AdminDeafened)
}
