package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestHistoryPagesCompleteAndStayInChannel(t *testing.T) {
	a, source, target := routingTestApp(t)
	other := a.upsertCanal("ROOM03", "Tres", "", "")
	a.currentChannelID = other
	const total = 1203
	tx, err := a.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(`INSERT INTO usuario (id, nombre) VALUES ('Ana', 'Ana')`); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < total; i++ {
		if _, err := tx.Exec(`INSERT INTO mensaje (contenido, tipo, uid, id_canal, id_usuario, creado_en)
			VALUES (?, 'text', ?, ?, 'Ana', '2026-12-25 12:00:00')`,
			"repetido", fmt.Sprintf("uid-%04d", i), source); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if _, err := a.saveMessageFull(other, "Ana", "ajeno", "text", "", "other", ""); err != nil {
		t.Fatal(err)
	}
	var cursor int64
	pages := 0
	for {
		history, next, err := a.exportHistoryPage(source, cursor)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(history, "ajeno") {
			t.Fatal("la página contiene otro canal")
		}
		if _, err := a.mergeHistoryResult(target, history); err != nil {
			t.Fatal(err)
		}
		pages++
		if next == 0 {
			break
		}
		if next <= cursor {
			t.Fatal("el cursor no avanzó")
		}
		cursor = next
	}
	if pages < 3 {
		t.Fatalf("se esperaban al menos tres páginas, hubo %d", pages)
	}
	var count int
	if err := a.db.QueryRow(`SELECT COUNT(*) FROM mensaje WHERE id_canal = ?`, target).Scan(&count); err != nil || count != total {
		t.Fatalf("historial incompleto: %d, error %v", count, err)
	}
	if got := a.GetChatHistory(); len(got) != 1 || got[0].Text != "ajeno" {
		t.Fatalf("se alteró el canal visible: %+v", got)
	}
}

func TestHistoryPagesUseEncodedSize(t *testing.T) {
	a, source, _ := routingTestApp(t)
	for i := 0; i < 4; i++ {
		if _, err := a.saveMessageFull(source, "Ana", strings.Repeat(`"\\`, 90000), "text", "", fmt.Sprint(i), ""); err != nil {
			t.Fatal(err)
		}
	}
	history, next, err := a.exportHistoryPage(source, 0)
	if err != nil || next == 0 {
		t.Fatalf("se esperaba paginación, cursor %d, error %v", next, err)
	}
	wire, err := json.Marshal(Packet{Type: "history", Room: "ROOM01", History: history})
	if err != nil || len(wire) > historyBudget+4096 {
		t.Fatalf("tamaño de paquete inesperado: %d, error %v", len(wire), err)
	}
}

func TestHistoryFragmentsAreAssembledPerSession(t *testing.T) {
	first, second := &PeerSession{}, &PeerSession{}
	part := func(index int, data string) Packet {
		return Packet{HistoryPaging: true, HistoryAfter: 10, HistoryNext: 20,
			HistoryParts: 2, HistoryPart: index, History: base64.StdEncoding.EncodeToString([]byte(data))}
	}
	if _, ok := first.assembleHistory(part(0, "[")); ok {
		t.Fatal("se completó antes de tiempo")
	}
	if _, ok := second.assembleHistory(part(1, "x")); ok {
		t.Fatal("se mezclaron conexiones")
	}
	if got, ok := first.assembleHistory(part(1, "]")); !ok || got != "[]" {
		t.Fatalf("fragmentos incorrectos: %q, %v", got, ok)
	}
}
