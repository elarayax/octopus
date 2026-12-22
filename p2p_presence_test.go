package main

import (
	"database/sql"
	"testing"
)

func TestGetUsersShowsConnectedPeerWithSameName(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schemaSQL); err != nil {
		t.Fatal(err)
	}

	app := NewApp()
	app.db = db
	app.myCode = "ABC234"
	app.username = "Alex"
	app.upsertMiembro(app.myCode, "Alex", "")
	app.upsertMiembro("DEF567", "Alex", "")
	app.onlineSet["DEF567"] = true

	users := app.GetUsers()
	if len(users) != 2 || !users[0].Self || users[1].Code != "DEF567" || !users[1].Online {
		t.Fatalf("se esperaba el usuario local y el peer activo con el mismo nombre: %+v", users)
	}
}
