package main

import (
	"database/sql"
	"testing"
)

func TestGeneralMessageActionsKeepPeerMessagesAndOriginalHistory(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schemaSQL); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO canal(id, codigo, nombre) VALUES (1, 'LOCAL', 'Local');
		INSERT INTO usuario(id, nombre) VALUES ('Alex', 'Alex');
		INSERT INTO mensaje(id, contenido, id_canal, id_usuario, local_author)
		VALUES (1, 'Mío', 1, 'Alex', 1), (2, 'Remoto', 1, 'Alex', 0)`); err != nil {
		t.Fatal(err)
	}
	app := &App{db: db, currentChannelID: 1}
	if err := app.ChangeOwnChatMessage("LOCAL", generalTextChat, 2, "delete", ""); err == nil {
		t.Fatal("se pudo eliminar un mensaje remoto con el mismo nombre")
	}
	if err := app.ChangeOwnChatMessage("LOCAL", generalTextChat, 1, "edit", "Editado"); err != nil {
		t.Fatal(err)
	}
	if history := app.GetChatHistory(); len(history) != 2 || !history[0].Edited || history[0].Text != "Editado" {
		t.Fatalf("no se aplicó la edición local: %+v", history)
	}
	if err := app.ChangeOwnChatMessage("LOCAL", generalTextChat, 1, "delete", ""); err != nil {
		t.Fatal(err)
	}
	if history := app.GetChatHistory(); len(history) != 1 || history[0].Text != "Remoto" {
		t.Fatalf("se modificó el mensaje incorrecto: %+v", history)
	}
	var original string
	if err := db.QueryRow(`SELECT contenido FROM mensaje WHERE id = 1`).Scan(&original); err != nil || original != "Mío" {
		t.Fatalf("se perdió el mensaje original de la sincronización: %q, %v", original, err)
	}
}
