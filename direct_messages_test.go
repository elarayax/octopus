package main

import (
	"database/sql"
	"testing"
)

func TestFriendRequestFromUnknownPeerAndBlock(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schemaSQL); err != nil {
		t.Fatal(err)
	}
	app := &App{db: db, username: "Local", directCode: "MNOPQR"}
	peer := "ABCDEF"
	request := directPacket{Token: directToken(), Sender: "Ana", Kind: "friend_request"}
	if err := app.storeDirectMessage(peer, request); err != nil {
		t.Fatal(err)
	}
	contacts, err := app.ListFriendContacts()
	if err != nil || len(contacts) != 1 || contacts[0].Status != "incoming" {
		t.Fatalf("solicitud entrante: %+v, %v", contacts, err)
	}
	if err := app.SetFriendContact(peer, "Ana", "accept"); err != nil {
		t.Fatal(err)
	}
	if err := app.storeDirectMessage(peer, request); err != nil {
		t.Fatal(err)
	}
	if err := app.QueueDirectText(peer, "Hola"); err != nil {
		t.Fatal(err)
	}
	if err := app.SetFriendContact(peer, "Ana", "block"); err != nil {
		t.Fatal(err)
	}
	if err := app.QueueDirectText(peer, "Bloqueado"); err == nil {
		t.Fatal("se pudo escribir al contacto bloqueado")
	}
	packet := directPacket{Token: directToken(), Sender: "Ana", Kind: "text", Body: "Bloqueado"}
	_ = app.storeDirectMessage(peer, packet)
	var count int
	if err := db.QueryRow("SELECT COUNT(*) FROM direct_message WHERE token = ?", packet.Token).Scan(&count); err != nil || count != 0 {
		t.Fatalf("mensaje bloqueado guardado: %d, %v", count, err)
	}
}

func TestDirectMessagesPersistPendingAndReadByContact(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schemaSQL); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO miembro(codigo, nombre) VALUES ('ABCDEF', 'Ana'), ('GHIJKL', 'Luis')"); err != nil {
		t.Fatal(err)
	}
	app := &App{db: db, username: "Local", directCode: "MNOPQR"}
	if err := app.QueueDirectText("ABCDEF", "https://example.com"); err != nil {
		t.Fatal(err)
	}
	if err := app.QueueDirectAttachment("ABCDEF", "archivo.txt", "aG9sYQ==", false); err != nil {
		t.Fatal(err)
	}

	ana := directPacket{Token: directToken(), Sender: "Ana", Kind: "text", Body: "Hola"}
	luis := directPacket{Token: directToken(), Sender: "Luis", Kind: "text", Body: "Buenas"}
	for _, received := range []struct {
		peer   string
		packet directPacket
	}{{"ABCDEF", ana}, {"ABCDEF", ana}, {"GHIJKL", luis}} {
		if err := app.storeDirectMessage(received.peer, received.packet); err != nil {
			t.Fatal(err)
		}
	}
	counts, err := app.GetDirectUnread()
	if err != nil || counts["ABCDEF"] != 1 || counts["GHIJKL"] != 1 {
		t.Fatalf("conteo incorrecto tras reintentar: %v, %v", counts, err)
	}
	history, err := app.OpenDirectHistory("ABCDEF")
	if err != nil || len(history) != 3 || !history[0].Pending || !history[1].Pending ||
		history[1].File == nil || history[1].File.Name != "archivo.txt" ||
		history[2].Pending || history[2].Text != ana.Body {
		t.Fatalf("historial incorrecto: %+v, %v", history, err)
	}
	if err := app.MarkDirectRead("ABCDEF", []int64{history[2].ID}); err != nil {
		t.Fatal(err)
	}
	counts, err = app.GetDirectUnread()
	if err != nil || counts["ABCDEF"] != 0 || counts["GHIJKL"] != 1 {
		t.Fatalf("leer una conversación afectó otra: %v, %v", counts, err)
	}
}
