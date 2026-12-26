package main

import (
	"strings"
	"testing"
)

func TestMessageSaveFailureIsReportedAndRolledBack(t *testing.T) {
	a, channel, _ := routingTestApp(t)
	a.currentChannelID = channel
	a.peers["peer"] = &PeerSession{id: "peer", channelCode: "ROOM01", channelID: channel}
	if _, err := a.db.Exec(`CREATE TRIGGER fail_message BEFORE INSERT ON mensaje BEGIN SELECT RAISE(FAIL, 'fallo de prueba'); END`); err != nil {
		t.Fatal(err)
	}
	if res := a.SendMessage("hola", ""); !strings.HasPrefix(res, "Error guardando el mensaje localmente:") {
		t.Fatalf("se esperaba un error de guardado, se obtuvo %q", res)
	}
	if _, ok := a.storeIncomingMessage(channel, "ROOM01", Packet{Sender: "Ana", Text: "hola", MsgID: "test"}, "text"); ok {
		t.Fatal("se aceptó un mensaje que no se guardó")
	}
	var count int
	if err := a.db.QueryRow(`SELECT COUNT(*) FROM usuario`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("la transacción dejó usuarios parciales: count=%d err=%v", count, err)
	}
	if n := a.mergeHistory(channel, `[{"sender":"Ana","body":"hola","kind":"text","time":"2026-12-25 12:00:00","uid":"test"}]`); n != 0 {
		t.Fatalf("se contaron mensajes no guardados: %d", n)
	}
}

func TestFailedSendRemovesLocalCopy(t *testing.T) {
	a, channel, _ := routingTestApp(t)
	a.currentChannelID = channel
	a.peers["peer"] = &PeerSession{id: "peer", channelCode: "ROOM01", channelID: channel}
	if res := a.SendMessage("hola", ""); !strings.HasPrefix(res, "Error:") {
		t.Fatalf("se esperaba un error de envío, se obtuvo %q", res)
	}
	var count int
	if err := a.db.QueryRow(`SELECT COUNT(*) FROM mensaje`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("quedó una copia sin enviar: count=%d err=%v", count, err)
	}
}
