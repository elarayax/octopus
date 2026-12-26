package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"testing"
	"time"

	"github.com/pion/webrtc/v4"
)

func directTestApp(t *testing.T, code, peer, name string) *App {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schemaSQL); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO miembro(codigo, nombre) VALUES (?, ?)`, peer, peer); err != nil {
		t.Fatal(err)
	}
	return &App{db: db, directCode: code, username: name}
}

// Exercise the production outbox and receiver over a real local Pion data channel.
func deliverTestDirect(t *testing.T, sender, receiver *App, receiverCode, senderCode string) {
	t.Helper()
	a, err := webrtc.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	b, err := webrtc.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	acks := make(chan string, 10)
	failures := make(chan error, 10)
	opened := make(chan struct{})
	b.OnDataChannel(func(dc *webrtc.DataChannel) {
		dc.OnMessage(func(msg webrtc.DataChannelMessage) {
			var packet directPacket
			if err := json.Unmarshal(msg.Data, &packet); err != nil {
				failures <- err
				return
			}
			if !validDirectPacket(packet) {
				failures <- context.Canceled
				return
			}
			if err := receiver.storeDirectMessage(senderCode, packet); err != nil {
				failures <- err
				return
			}
			ack, _ := json.Marshal(directPacket{Token: packet.Token, Ack: true})
			if err := dc.SendText(string(ack)); err != nil {
				failures <- err
			}
		})
	})
	dc, err := a.CreateDataChannel(directLabel, nil)
	if err != nil {
		t.Fatal(err)
	}
	dc.OnOpen(func() { close(opened) })
	dc.OnMessage(func(msg webrtc.DataChannelMessage) {
		var ack directPacket
		if json.Unmarshal(msg.Data, &ack) == nil && ack.Ack {
			acks <- ack.Token
		}
	})
	offer, err := a.CreateOffer(nil)
	if err != nil {
		t.Fatal(err)
	}
	gather := webrtc.GatheringCompletePromise(a)
	if err = a.SetLocalDescription(offer); err != nil {
		t.Fatal(err)
	}
	select {
	case <-gather:
	case <-time.After(10 * time.Second):
		t.Fatal("ICE offer timeout")
	}
	if err = b.SetRemoteDescription(*a.LocalDescription()); err != nil {
		t.Fatal(err)
	}
	answer, err := b.CreateAnswer(nil)
	if err != nil {
		t.Fatal(err)
	}
	gather = webrtc.GatheringCompletePromise(b)
	if err = b.SetLocalDescription(answer); err != nil {
		t.Fatal(err)
	}
	select {
	case <-gather:
	case <-time.After(10 * time.Second):
		t.Fatal("ICE answer timeout")
	}
	if err = a.SetRemoteDescription(*b.LocalDescription()); err != nil {
		t.Fatal(err)
	}
	select {
	case <-opened:
	case <-time.After(10 * time.Second):
		t.Fatal("data channel timeout")
	}
	sender.deliverDirect(receiverCode, dc, acks)
	select {
	case err := <-failures:
		t.Fatal(err)
	default:
	}
	var pending int
	if err := sender.db.QueryRow(`SELECT count(*) FROM direct_message WHERE peer = ? AND own = 1 AND delivered = 0`, receiverCode).Scan(&pending); err != nil || pending != 0 {
		t.Fatalf("pendientes %d: %v", pending, err)
	}
}

func TestDirectDeliveryReadAndReconnect(t *testing.T) {
	a := directTestApp(t, "AAAAAA", "BBBBBB", "A")
	b := directTestApp(t, "BBBBBB", "AAAAAA", "B")
	if err := a.QueueDirectText("BBBBBB", "Hola"); err != nil {
		t.Fatal(err)
	}
	h, err := a.OpenDirectHistory("BBBBBB")
	if err != nil || len(h) != 1 || !h[0].Pending || h[0].Read {
		t.Fatalf("pendiente: %+v %v", h, err)
	}
	if counts, err := b.GetDirectUnread(); err != nil || len(counts) != 0 {
		t.Fatalf("antes de conectar: %v %v", counts, err)
	}
	deliverTestDirect(t, a, b, "BBBBBB", "AAAAAA")
	h, _ = a.OpenDirectHistory("BBBBBB")
	if !h[0].Delivered || h[0].Read {
		t.Fatalf("entrega: %+v", h)
	}
	incoming, err := b.OpenDirectHistory("AAAAAA")
	if err != nil || len(incoming) != 1 {
		t.Fatalf("recepción: %+v %v", incoming, err)
	}
	counts, _ := b.GetDirectUnread()
	if counts["AAAAAA"] != 1 {
		t.Fatalf("abrir historial marcó lectura: %v", counts)
	}
	if err := b.MarkDirectRead("AAAAAA", []int64{incoming[0].ID, incoming[0].ID}); err != nil {
		t.Fatal(err)
	}
	counts, _ = b.GetDirectUnread()
	if len(counts) != 0 {
		t.Fatalf("sin leer: %v", counts)
	}
	deliverTestDirect(t, b, a, "AAAAAA", "BBBBBB")
	h, _ = a.OpenDirectHistory("BBBBBB")
	if len(h) != 1 || !h[0].Read || !h[0].Delivered {
		t.Fatalf("lectura: %+v", h)
	}
}

func TestDirectHistoryPageAndRetry(t *testing.T) {
	a := directTestApp(t, "AAAAAA", "BBBBBB", "A")
	for _, body := range []string{"uno", "dos", "tres"} {
		if err := a.QueueDirectText("BBBBBB", body); err != nil {
			t.Fatal(err)
		}
	}
	h, err := a.OpenDirectHistoryPage("BBBBBB", 2)
	if err != nil || len(h) != 2 || h[0].Text != "dos" || h[1].Text != "tres" {
		t.Fatalf("página: %+v %v", h, err)
	}
	if _, err := a.db.Exec("UPDATE direct_message SET send_failed = 1 WHERE id = ?", h[0].ID); err != nil {
		t.Fatal(err)
	}
	if err := a.RetryDirectMessage("BBBBBB", h[0].ID); err != nil {
		t.Fatal(err)
	}
	h, err = a.OpenDirectHistoryPage("BBBBBB", 2)
	if err != nil || h[0].Failed || !h[0].Pending {
		t.Fatalf("reintento: %+v %v", h, err)
	}
}

func TestDirectConversationsIsolatedByRecipient(t *testing.T) {
	a := directTestApp(t, "AAAAAA", "BBBBBB", "A")
	b := directTestApp(t, "BBBBBB", "AAAAAA", "B")
	c := directTestApp(t, "CCCCCC", "AAAAAA", "C")
	if _, err := a.db.Exec("INSERT INTO miembro(codigo, nombre) VALUES ('CCCCCC', 'C')"); err != nil {
		t.Fatal(err)
	}
	if err := a.QueueDirectText("BBBBBB", "Solo para B"); err != nil {
		t.Fatal(err)
	}
	empty, err := a.OpenDirectHistory("CCCCCC")
	if err != nil || len(empty) != 0 {
		t.Fatalf("historial C contaminado: %+v %v", empty, err)
	}
	deliverTestDirect(t, a, b, "BBBBBB", "AAAAAA")
	empty, err = c.OpenDirectHistory("AAAAAA")
	if err != nil || len(empty) != 0 {
		t.Fatalf("C recibió mensajes de B: %+v %v", empty, err)
	}
	if err := a.QueueDirectText("CCCCCC", "Solo para C"); err != nil {
		t.Fatal(err)
	}
	deliverTestDirect(t, a, c, "CCCCCC", "AAAAAA")
	for _, test := range []struct {
		app        *App
		peer, body string
	}{{a, "BBBBBB", "Solo para B"}, {a, "CCCCCC", "Solo para C"}, {b, "AAAAAA", "Solo para B"}, {c, "AAAAAA", "Solo para C"}} {
		h, err := test.app.OpenDirectHistory(test.peer)
		if err != nil || len(h) != 1 || h[0].Peer != test.peer || h[0].Text != test.body {
			t.Fatalf("conversación %s: %+v %v", test.peer, h, err)
		}
	}
}
