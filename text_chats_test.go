package main

import (
	"database/sql"
	"testing"
)

func TestLocalTextChatsKeepSeparateHistories(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schemaSQL); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO canal(codigo, nombre) VALUES ('LOCAL', 'Local')`); err != nil {
		t.Fatal(err)
	}
	app := &App{db: db, username: "Propietario"}
	save := func(name string) {
		t.Helper()
		config := `[{"id":"text-general","name":"General"},{"id":"one","name":"` + name +
			`","permissions":["Enviar texto"]},{"id":"two","name":"Reglas","permissions":[]}]`
		if err := app.SaveTextChats("LOCAL", config); err != nil {
			t.Fatal(err)
		}
	}
	save("Conversación")
	if err := app.SendLocalText("LOCAL", "one", "Hola"); err != nil {
		t.Fatal(err)
	}
	if err := app.SendLocalText("LOCAL", "two", "Bloqueado"); err == nil {
		t.Fatal("se pudo escribir en un chat de solo lectura")
	}
	save("Nuevo nombre")
	history, err := app.GetLocalTextHistory("LOCAL", "one")
	if err != nil || len(history) != 1 || history[0].Text != "Hola" {
		t.Fatalf("el historial no sobrevivió al cambio de nombre: %+v, %v", history, err)
	}
	history, err = app.GetLocalTextHistory("LOCAL", "two")
	if err != nil || len(history) != 0 {
		t.Fatalf("se mezclaron los historiales: %+v, %v", history, err)
	}
}
