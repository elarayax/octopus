package main

import (
	"testing"
	"time"
)

func TestVoiceSpaceAdmissionCountsOnlyItsMembers(t *testing.T) {
	app := &App{
		myCode: "host",
		voiceCatalogs: map[string][]VoiceSpace{"host": {
			{ID: "games", Limit: 2, Access: "Privado", Users: []string{"first", "second"}},
		}},
		voicePeers: map[string]Packet{"other-room": {Room: "host"}},
	}
	if got := app.voiceAdmissionLocked("host", "games", "first"); got != "" {
		t.Fatalf("autorizado: %s", got)
	}
	if got := app.voiceAdmissionLocked("host", "games", "outsider"); got == "" {
		t.Fatal("se permitió el acceso sin autorización")
	}
	app.voiceRoomCode, app.voiceSpace = "host", "games"
	app.voiceReservations = map[string]voiceReservation{"first": {"host", "games", time.Now().Add(time.Minute)}}
	if got := app.voiceAdmissionLocked("host", "games", "second"); got != "La sala está llena." {
		t.Fatalf("la reserva y el anfitrión deben ocupar el cupo: %q", got)
	}
	if got := app.voiceAdmissionLocked("host", "games", "first"); got != "" {
		t.Fatalf("la reserva del propio usuario no debe contarse dos veces: %s", got)
	}
}

func TestVoiceMediaDoesNotPlayAcrossRooms(t *testing.T) {
	app := &App{currentChannelID: 1, voiceRoomID: 1, voiceRoomCode: "host", voiceSpace: "games"}
	if listen, _ := app.routeVoiceMedia("host", &Packet{Room: "host", VoiceSpace: "general"}, false); listen {
		t.Fatal("se aceptó audio de otra sala")
	}
	if listen, _ := app.routeVoiceMedia("host", &Packet{Room: "host", VoiceSpace: "games"}, true); !listen {
		t.Fatal("se descartó video de la misma sala")
	}
	if listen, _ := app.routeVoiceMedia("other", &Packet{Room: "host", VoiceSpace: "games"}, false); listen {
		t.Fatal("se aceptó audio de un nodo distinto del anfitrión")
	}
}
