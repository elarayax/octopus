package main

import (
	"database/sql"
	"fmt"
	"testing"
)

func TestChannelHistoryPagesIsolationAndDedup(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err = db.Exec(schemaSQL); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("CREATE UNIQUE INDEX mensaje_canal_uid ON mensaje(id_canal,uid) WHERE uid IS NOT NULL AND uid <> ''"); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO canal(id,codigo) VALUES (1,'AAAAAA'),(2,'BBBBBB');
		INSERT INTO usuario(id,nombre) VALUES ('Ana','Ana')`); err != nil {
		t.Fatal(err)
	}
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 1002; i++ {
		if _, err = tx.Exec("INSERT INTO mensaje(contenido,tipo,id_canal,id_usuario,uid) VALUES ('hola','text',1,'Ana',?)", fmt.Sprint(i)); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	a := &App{db: db}
	var cursor int64
	pages, total := 0, 0
	for {
		raw, next, err := a.exportChannelHistoryPage(1, cursor)
		if err != nil {
			t.Fatal(err)
		}
		n, err := a.mergeChannelHistory(2, raw)
		if err != nil {
			t.Fatal(err)
		}
		total += n
		if n, err = a.mergeChannelHistory(2, raw); err != nil || n != 0 {
			t.Fatalf("duplicados: %d %v", n, err)
		}
		pages++
		if next == 0 {
			break
		}
		if next <= cursor {
			t.Fatal("cursor inválido")
		}
		cursor = next
	}
	if total != 1002 || pages < 3 {
		t.Fatalf("historial incompleto: %d en %d páginas", total, pages)
	}
}
