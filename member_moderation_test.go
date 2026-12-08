package main

import "testing"

func TestModerationRejectsNonHost(t *testing.T) {
	app := &App{myCode: "member"}
	if err := app.ModerateMember("host", "other", "kick", ""); err == nil {
		t.Fatal("un miembro pudo ejecutar una acción del anfitrión")
	}
}

func TestModeratedMicrophoneCannotSendAudioToHost(t *testing.T) {
	app := &App{
		isHost: true, myCode: "host", currentChannelID: 1, voiceRoomID: 1, voiceRoomCode: "host",
		voicePeers: map[string]Packet{"guest": {Room: "host", AdminMuted: true}},
	}
	packet := Packet{Room: "host"}
	if listen, _ := app.routeVoiceMedia("guest", &packet, false); listen {
		t.Fatal("se aceptó audio de un participante silenciado por el anfitrión")
	}
	if listen, _ := app.routeVoiceMedia("guest", &packet, true); !listen {
		t.Fatal("el silenciamiento de micrófono bloqueó también el video")
	}
}
