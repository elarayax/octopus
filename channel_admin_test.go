package main

import (
	"database/sql"
	"encoding/json"
	"path/filepath"
	"testing"
	"time"
)

func testAdminConfig() ChannelAdministration {
	return ChannelAdministration{
		Roles: []AdminRole{
			{ID: "owner", Name: "Propietario"}, {ID: "admin", Name: "Administrador"},
			{ID: "moderator", Name: "Moderador"}, {ID: "member", Name: "Miembro", Permissions: []string{"Conectarse", "Usar micrófono", "Leer mensajes", "Enviar texto"}},
			{ID: "guest", Name: "Invitado", Permissions: []string{"Leer mensajes"}},
		},
		Voice:       []AdminSpace{{ID: "voice-general", Name: "Voz", Limit: 6, Access: "Privado", Roles: []string{"admin"}, Permissions: []string{"Conectarse"}}},
		Text:        []AdminSpace{{ID: generalTextChat, Name: "General", Access: "Público", Permissions: []string{"Leer mensajes", "Enviar texto"}}},
		Assignments: map[string]string{}, Privacy: AdminPrivacy{Access: "Privado", Guests: true},
	}
}

func TestChannelAdminOwnershipPersistenceAndInvitations(t *testing.T) {
	path := filepath.Join(t.TempDir(), "admin.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(schemaSQL); err != nil {
		t.Fatal(err)
	}
	a := &App{db: db, directCode: "AAAAAA"}
	b := &App{db: db, directCode: "BBBBBB"}
	raw, _ := json.Marshal(testAdminConfig())
	if err := a.SaveChannelAdministration("AAAAAA", string(raw), "Configuró"); err != nil {
		t.Fatal(err)
	}
	if err := b.SaveChannelAdministration("BBBBBB", string(raw), "Configuró"); err != nil {
		t.Fatal(err)
	}
	if a.SaveChannelAdministration("BBBBBB", string(raw), "Ataque") == nil ||
		b.SaveChannelAdministration("AAAAAA", string(raw), "Ataque") == nil {
		t.Fatal("propiedad cruzada")
	}
	invite, err := a.CreateChannelInvitation("AAAAAA", "guest", 1, 1)
	if err != nil {
		t.Fatal(err)
	}
	if err := a.admitChannelOffer(channelOffer{From: "CCCCCC", To: "AAAAAA", Public: "key-c", Invite: invite}); err != nil {
		t.Fatal(err)
	}
	if err := a.admitChannelOffer(channelOffer{From: "DDDDDD", To: "AAAAAA", Public: "key-d", Invite: invite}); err == nil {
		t.Fatal("se excedió el límite")
	}
	if err := b.admitChannelOffer(channelOffer{From: "EEEEEE", To: "BBBBBB", Public: "key-e", Invite: invite}); err == nil {
		t.Fatal("invitación cruzada")
	}
	if err := a.RevokeChannelInvitation("AAAAAA", invite); err != nil {
		t.Fatal(err)
	}
	if err := a.admitChannelOffer(channelOffer{From: "FFFFFF", To: "AAAAAA", Public: "key-f", Invite: invite}); err == nil {
		t.Fatal("invitación revocada")
	}
	expired, err := a.CreateChannelInvitation("AAAAAA", "member", 1, 2)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("UPDATE channel_invitation SET expires_at = ? WHERE code = ?", time.Now().Unix()-1, expired); err != nil {
		t.Fatal(err)
	}
	if err := a.admitChannelOffer(channelOffer{From: "GGGGGG", To: "AAAAAA", Public: "key-g", Invite: expired}); err == nil {
		t.Fatal("invitación vencida")
	}
	if err := a.admitChannelOffer(channelOffer{From: "CCCCCC", To: "AAAAAA", Public: "otra"}); err == nil {
		t.Fatal("identidad cambiada")
	}
	if err := a.SetChannelMemberAccess("AAAAAA", "CCCCCC", "blocked"); err != nil {
		t.Fatal(err)
	}
	if err := a.admitChannelOffer(channelOffer{From: "CCCCCC", To: "AAAAAA", Public: "key-c"}); err == nil {
		t.Fatal("miembro bloqueado")
	}
	db.Close()
	db, err = sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	a.db = db
	if _, err := a.GetChannelAdministration("AAAAAA"); err != nil {
		t.Fatal(err)
	}
	events, err := a.GetChannelAdminActivity("AAAAAA")
	if err != nil || len(events) < 4 {
		t.Fatalf("actividad persistente: %v %v", events, err)
	}
	config, err := a.loadChannelAdministration("AAAAAA")
	if err != nil || config.roleFor("CCCCCC", "AAAAAA") != "guest" {
		t.Fatalf("rol: %v %v", config, err)
	}
}

func TestChannelAdminPermissionResolution(t *testing.T) {
	c := testAdminConfig()
	room := AdminSpace{Access: "Privado", Roles: []string{"member"}, Permissions: []string{"Conectarse"}}
	if !c.permits(room, "BBBBBB", "AAAAAA", "Conectarse") || c.permits(room, "BBBBBB", "AAAAAA", "Usar micrófono") {
		t.Fatal("permisos del espacio")
	}
	room.Access = "Visible con acceso restringido"
	room.Roles = nil
	if c.permits(room, "BBBBBB", "AAAAAA", "Conectarse") {
		t.Fatal("acceso restringido")
	}
	room.Access = "Público"
	room.Overrides = map[string][]string{"member": {}}
	if c.permits(room, "BBBBBB", "AAAAAA", "Conectarse") {
		t.Fatal("excepción del canal")
	}
	if !c.permits(room, "AAAAAA", "AAAAAA", "Conectarse") {
		t.Fatal("propietario")
	}
}
