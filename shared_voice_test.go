package main

import (
	"database/sql"
	"encoding/json"
	"testing"
	"time"

	"github.com/pion/webrtc/v4"
)

func TestVoiceRepliesAreCorrelatedAndCancelled(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err = db.Exec("CREATE TABLE canal (id INTEGER PRIMARY KEY, codigo TEXT); INSERT INTO canal VALUES (1, 'ABC234')"); err != nil {
		t.Fatal(err)
	}
	first, second := &webrtc.DataChannel{}, &webrtc.DataChannel{}
	a := &App{db: db, currentChannelID: 1, voiceRequests: map[string]*voiceRequest{
		"1": {host: "ABC234", space: "room", replyType: "livekit_reply", channel: first, result: make(chan voiceResponse, 1)},
		"2": {host: "ABC234", space: "room", replyType: "voice_space_reply", channel: first, result: make(chan voiceResponse, 1)},
	}}
	packet := Packet{Type: "livekit_reply", Room: "ABC234", VoiceSpace: "room", Kind: "1", Text: "token"}
	a.deliverVoiceReplyLocked("ABC234", second, packet)
	if len(a.voiceRequests["1"].result) != 0 {
		t.Fatal("se aceptó una respuesta de otro canal de datos")
	}
	a.deliverVoiceReplyLocked("ABC234", first, packet)
	if got := <-a.voiceRequests["1"].result; got.text != "token" || got.err != nil {
		t.Fatalf("respuesta incorrecta: %+v", got)
	}
	if len(a.voiceRequests["2"].result) != 0 {
		t.Fatal("una solicitud recibió la respuesta de otra")
	}
	a.cancelVoiceRequestsLocked("ABC234")
	if got := <-a.voiceRequests["2"].result; got.err == nil {
		t.Fatal("la desconexión debe cancelar la solicitud pendiente")
	}
}

// Exercises Octopus admission over local Pion data channels, without LiveKit media.
func TestVoiceAdmissionLocalPeers(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err = db.Exec("CREATE TABLE canal (id INTEGER PRIMARY KEY, codigo TEXT); INSERT INTO canal VALUES (1, 'ABC234')"); err != nil {
		t.Fatal(err)
	}
	host := &App{isHost: true, myCode: "ABC234", peers: make(map[string]*PeerSession),
		voiceCatalogs: map[string][]VoiceSpace{"ABC234": {{ID: "games", Limit: 2, Access: "Público"}}}}
	clients := make([]*App, 3)
	for i, id := range []string{"DEF234", "GHI234", "JKL234"} {
		client := &App{db: db, currentChannelID: 1, peers: make(map[string]*PeerSession)}
		clients[i] = client
		local, err := webrtc.NewPeerConnection(webrtc.Configuration{})
		if err != nil {
			t.Fatal(err)
		}
		remote, err := webrtc.NewPeerConnection(webrtc.Configuration{})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = local.Close(); _ = remote.Close() })
		dc, err := local.CreateDataChannel("chat", nil)
		if err != nil {
			t.Fatal(err)
		}
		client.peers["ABC234"] = &PeerSession{dc: dc}
		opened := make(chan struct{})
		dc.OnOpen(func() { close(opened) })
		dc.OnMessage(func(msg webrtc.DataChannelMessage) {
			var packet Packet
			if json.Unmarshal(msg.Data, &packet) == nil {
				client.mu.Lock()
				client.deliverVoiceReplyLocked("ABC234", dc, packet)
				client.mu.Unlock()
			}
		})
		remote.OnDataChannel(func(ch *webrtc.DataChannel) {
			host.mu.Lock()
			host.peers[id] = &PeerSession{dc: ch}
			host.mu.Unlock()
			ch.OnMessage(func(msg webrtc.DataChannelMessage) {
				var packet Packet
				if json.Unmarshal(msg.Data, &packet) == nil {
					host.handleVoiceSpacePacket(id, ch, packet)
				}
			})
		})
		offer, err := local.CreateOffer(nil)
		if err != nil {
			t.Fatal(err)
		}
		complete := webrtc.GatheringCompletePromise(local)
		if err = local.SetLocalDescription(offer); err != nil {
			t.Fatal(err)
		}
		select {
		case <-complete:
		case <-time.After(10 * time.Second):
			t.Fatal("ICE local sin respuesta")
		}
		if err = remote.SetRemoteDescription(*local.LocalDescription()); err != nil {
			t.Fatal(err)
		}
		answer, err := remote.CreateAnswer(nil)
		if err != nil {
			t.Fatal(err)
		}
		complete = webrtc.GatheringCompletePromise(remote)
		if err = remote.SetLocalDescription(answer); err != nil {
			t.Fatal(err)
		}
		select {
		case <-complete:
		case <-time.After(10 * time.Second):
			t.Fatal("ICE remoto sin respuesta")
		}
		if err = local.SetRemoteDescription(*remote.LocalDescription()); err != nil {
			t.Fatal(err)
		}
		select {
		case <-opened:
		case <-time.After(10 * time.Second):
			t.Fatal("canal P2P sin abrir")
		}
	}
	results := make(chan string, 3)
	for _, client := range clients {
		go func(client *App) {
			message, err := client.requestVoicePacket("ABC234", "games", "voice_space_enter", "voice_space_reply", 4*time.Second)
			if err != nil {
				results <- err.Error()
				return
			}
			results <- message
		}(client)
	}
	accepted, full := 0, 0
	for range clients {
		switch message := <-results; message {
		case "":
			accepted++
		case "La sala está llena.":
			full++
		default:
			t.Fatalf("respuesta inesperada: %s", message)
		}
	}
	if accepted != 2 || full != 1 {
		t.Fatalf("admitidos %d, rechazados %d", accepted, full)
	}
	host.mu.Lock()
	clear(host.voiceReservations)
	host.mu.Unlock()
	if message, err := clients[0].requestVoicePacket("ABC234", "games", "voice_space_enter", "voice_space_reply", 4*time.Second); err != nil || message != "" {
		t.Fatalf("reingreso tras liberar cupo: %q, %v", message, err)
	}
}
