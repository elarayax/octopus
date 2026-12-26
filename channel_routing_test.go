package main

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func routingTestApp(t *testing.T) (*App, int, int) {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "routing.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if _, err := db.Exec(schemaSQL); err != nil {
		t.Fatal(err)
	}
	a := NewApp()
	a.db = db
	first := a.upsertCanal("ROOM01", "Uno", "", "")
	second := a.upsertCanal("ROOM02", "Dos", "", "")
	if first == 0 || second == 0 || first == second {
		t.Fatal("no se pudieron crear los canales de prueba")
	}
	return a, first, second
}

func TestIncomingMessageUsesSessionChannelAfterSwitch(t *testing.T) {
	a, first, second := routingTestApp(t)
	session := &PeerSession{id: "peer1", channelCode: "ROOM01", channelID: first}
	a.peers[session.id] = session
	a.currentChannelID = second

	for _, pkt := range []Packet{
		{Type: "text", Room: "ROOM01", Sender: "Ana", Text: "hola", MsgID: "one"},
		{Type: "image", Sender: "Ana", Image: "aW1hZ2U=", MsgID: "two"}, // cliente anterior
	} {
		id := a.channelForPacket(session, pkt)
		if id != first {
			t.Fatalf("destino recibido %d, esperado %d", id, first)
		}
		if _, ok := a.storeIncomingMessage(id, session.channelCode, pkt, pkt.Type); !ok {
			t.Fatal("mensaje rechazado")
		}
	}
	if a.currentChannelID != second {
		t.Fatal("recibir un mensaje cambió el canal visible")
	}
	if got := a.GetChatHistory(); len(got) != 0 {
		t.Fatalf("el canal visible recibió mensajes ajenos: %+v", got)
	}
	a.currentChannelID = first
	got := a.GetChatHistory()
	if len(got) != 2 || got[0].ChannelCode != "ROOM01" || got[0].Text != "hola" || got[1].Kind != "image" {
		t.Fatalf("historial incorrecto: %+v", got)
	}
}

func TestChannelRoutingRejectsMismatchedAndStaleSessions(t *testing.T) {
	a, first, _ := routingTestApp(t)
	old := &PeerSession{id: "peer", channelCode: "ROOM01", channelID: first}
	current := &PeerSession{id: "peer", channelCode: "ROOM01", channelID: first}
	a.peers["peer"] = current
	a.peers["other"] = &PeerSession{id: "other", channelCode: "ROOM02"}
	a.currentChannelID = first
	if a.channelForPacket(old, Packet{}) != 0 || a.channelForPacket(current, Packet{Room: "ROOM02"}) != 0 {
		t.Fatal("se aceptó una sesión antigua o un canal distinto")
	}
	if a.channelForPacket(current, Packet{}) != first {
		t.Fatal("el mensaje de un cliente anterior debe usar el canal de su sesión")
	}
	if got := a.sessionsForChannel("ROOM01"); len(got) != 1 || got[0] != current {
		t.Fatalf("destinatarios incorrectos: %+v", got)
	}
	if code, got := a.sessionsForActiveChannel(); code != "ROOM01" || len(got) != 1 || got[0] != current {
		t.Fatalf("sesiones del canal activo incorrectas: %s %+v", code, got)
	}
}

func TestHistorySyncUsesExplicitChannel(t *testing.T) {
	a, first, second := routingTestApp(t)
	a.currentChannelID = second
	a.saveMessageFull(second, "Ana", "otro", "text", "", "same", "")
	history := `[{"sender":"Ana","body":"hola","kind":"text","time":"2026-12-25 12:00:00","uid":"same"}]`
	if n := a.mergeHistory(first, history); n != 1 {
		t.Fatalf("se esperaba un mensaje nuevo en el canal uno, se añadieron %d", n)
	}
	if n := a.mergeHistory(first, history); n != 0 {
		t.Fatalf("la segunda sincronización duplicó %d mensajes", n)
	}
	if exported := a.exportHistory(first); !strings.Contains(exported, "hola") || strings.Contains(exported, "otro") {
		t.Fatalf("exportación del canal equivocado: %s", exported)
	}
	if got := a.GetChatHistory(); len(got) != 1 || got[0].Text != "otro" {
		t.Fatalf("la sincronización alteró el canal visible: %+v", got)
	}
}
