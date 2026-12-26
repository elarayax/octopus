package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
)

type AdminRole struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Color       string   `json:"color"`
	Description string   `json:"description"`
	Permissions []string `json:"permissions"`
}

type AdminSpace struct {
	ID           string              `json:"id"`
	Name         string              `json:"name"`
	Icon         string              `json:"icon"`
	Limit        int                 `json:"limit"`
	Access       string              `json:"access"`
	Type         string              `json:"type"`
	Users        string              `json:"users"`
	Roles        []string            `json:"roles"`
	Permissions  []string            `json:"permissions"`
	Overrides    map[string][]string `json:"overrides"`
	QuickCreated bool                `json:"quickCreated"`
}

type AdminPrivacy struct {
	Access   string `json:"access"`
	Guests   bool   `json:"guests"`
	Approval bool   `json:"approval"`
}

type ChannelAdministration struct {
	Voice       []AdminSpace      `json:"voice"`
	Text        []AdminSpace      `json:"text"`
	Roles       []AdminRole       `json:"roles"`
	Assignments map[string]string `json:"assignments"`
	Privacy     AdminPrivacy      `json:"privacy"`
}

// Local Wails calls can manage only this installation's personal channel.
// Remote packets never invoke this entry point.
func (a *App) adminOwner(channel string) (string, bool) {
	owner := a.directCode
	if owner == "" || a.db == nil || (channel != owner && channel != "LOCAL") {
		return "", false
	}
	return owner, true
}

func (a *App) loadChannelAdministration(channel string) (*ChannelAdministration, error) {
	if a.db == nil {
		return nil, errors.New("base de datos no disponible")
	}
	var raw, owner string
	err := a.db.QueryRow("SELECT owner_code, settings FROM channel_admin_config WHERE channel_code = ?", channel).Scan(&owner, &raw)
	if err != nil {
		return nil, err
	}
	if channel != "LOCAL" && owner != channel {
		return nil, errors.New("propietario inválido")
	}
	var config ChannelAdministration
	if err := json.Unmarshal([]byte(raw), &config); err != nil {
		return nil, err
	}
	return &config, nil
}

func (a *App) GetChannelAdministration(channel string) (string, error) {
	if _, ok := a.adminOwner(channel); !ok {
		return "", errors.New("solo el propietario puede consultar esta configuración")
	}
	var raw string
	err := a.db.QueryRow("SELECT settings FROM channel_admin_config WHERE channel_code = ? AND owner_code = ?", channel, a.directCode).Scan(&raw)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", nil
		}
		return "", err
	}
	return raw, nil
}

func (a *App) SaveChannelAdministration(channel, raw, action string) error {
	owner, ok := a.adminOwner(channel)
	if !ok {
		return errors.New("solo el propietario puede administrar este canal")
	}
	var config ChannelAdministration
	if len(raw) > 1024*1024 || json.Unmarshal([]byte(raw), &config) != nil || len(config.Roles) < 5 {
		return errors.New("configuración administrativa inválida")
	}
	roles := map[string]bool{}
	for _, role := range config.Roles {
		if role.ID == "" || roles[role.ID] || strings.TrimSpace(role.Name) == "" {
			return errors.New("rol inválido")
		}
		roles[role.ID] = true
	}
	for _, id := range []string{"owner", "admin", "moderator", "member", "guest"} {
		if !roles[id] {
			return errors.New("faltan roles predeterminados")
		}
	}
	for code, role := range config.Assignments {
		if !friendCodePattern.MatchString(code) || code == owner || role == "owner" || !roles[role] {
			return errors.New("asignación de rol inválida")
		}
	}
	for _, space := range config.Voice {
		if space.Limit < 1 || space.Limit > 10 || !validAdminAccess(space.Access) {
			return errors.New("sala de voz inválida")
		}
	}
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`INSERT INTO channel_admin_config(channel_code, owner_code, settings) VALUES (?, ?, ?)
		ON CONFLICT(channel_code) DO UPDATE SET settings = excluded.settings WHERE owner_code = excluded.owner_code`, channel, owner, raw)
	if err != nil {
		return err
	}
	if len(action) > 200 {
		action = action[:200]
	}
	if action == "" {
		action = "Actualizó la administración"
	}
	if _, err = tx.Exec("INSERT INTO channel_admin_activity(channel_code, actor_code, action, result) VALUES (?, ?, ?, 'confirmado')", channel, owner, action); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	a.UpdateVoiceSpaces(channel, adminVoiceSpaces(&config))
	a.publishAdminTextCatalog(channel)
	return nil
}

func validAdminAccess(access string) bool {
	return access == "Público" || access == "Privado" || access == "Visible con acceso restringido" || access == "Oculto"
}

func (c *ChannelAdministration) roleFor(code, owner string) string {
	if code == owner {
		return "owner"
	}
	if role := c.Assignments[code]; role != "" && role != "owner" {
		return role
	}
	return "member"
}

func (c *ChannelAdministration) permits(space AdminSpace, code, owner, permission string) bool {
	if code == owner {
		return true
	}
	role := c.roleFor(code, owner)
	base := []string(nil)
	for _, r := range c.Roles {
		if r.ID == role {
			base = r.Permissions
			break
		}
	}
	if space.Access != "Público" && !slices.Contains(space.Roles, role) {
		allowed := false
		for _, user := range strings.Split(space.Users, ",") {
			if strings.TrimSpace(user) == code {
				allowed = true
			}
		}
		if !allowed {
			return false
		}
	}
	if permission == "" {
		return true
	}
	if !slices.Contains(base, permission) {
		return false
	}
	if override, exists := space.Overrides[role]; exists {
		return slices.Contains(override, permission)
	}
	return space.Permissions == nil || slices.Contains(space.Permissions, permission)
}

func (a *App) voicePermits(channel string, room VoiceSpace, code, permission string) bool {
	config, err := a.loadChannelAdministration(channel)
	if err != nil {
		return room.permits(code)
	}
	return config.permits(AdminSpace{Access: room.Access, Roles: room.Roles, Users: strings.Join(room.Users, ","), Permissions: room.Permissions, Overrides: room.Overrides}, code, a.directCode, permission)
}

func adminVoiceSpaces(config *ChannelAdministration) []VoiceSpace {
	spaces := make([]VoiceSpace, 0, len(config.Voice))
	for _, room := range config.Voice {
		id := room.ID
		if id == "voice-general" {
			id = ""
		} else if !room.QuickCreated {
			continue
		}
		var users []string
		for _, code := range strings.Split(room.Users, ",") {
			if code = strings.TrimSpace(code); code != "" {
				users = append(users, code)
			}
		}
		spaces = append(spaces, VoiceSpace{ID: id, Name: room.Name, Icon: room.Icon, Limit: room.Limit, Access: room.Access,
			Users: users, Roles: room.Roles, Permissions: room.Permissions, Overrides: room.Overrides})
	}
	return spaces
}

type AdminActivity struct {
	ID     int64  `json:"id"`
	Actor  string `json:"actor"`
	Action string `json:"action"`
	Result string `json:"result"`
	Time   string `json:"time"`
}

func (a *App) GetChannelAdminActivity(channel string) ([]AdminActivity, error) {
	if _, ok := a.adminOwner(channel); !ok {
		return nil, errors.New("acceso denegado")
	}
	rows, err := a.db.Query("SELECT id, actor_code, action, result, created_at FROM channel_admin_activity WHERE channel_code = ? ORDER BY id DESC LIMIT 200", channel)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []AdminActivity
	for rows.Next() {
		var entry AdminActivity
		if err := rows.Scan(&entry.ID, &entry.Actor, &entry.Action, &entry.Result, &entry.Time); err != nil {
			return nil, err
		}
		result = append(result, entry)
	}
	return result, rows.Err()
}

type ChannelInvitation struct {
	ID      string `json:"id"`
	Role    string `json:"role"`
	Expires int64  `json:"expires"`
	Uses    int    `json:"uses"`
	Maximum int    `json:"maximum"`
	Revoked bool   `json:"revoked"`
}

func (a *App) CreateChannelInvitation(channel, role string, hours, maximum int) (string, error) {
	owner, ok := a.adminOwner(channel)
	if !ok || hours < 1 || hours > 168 || maximum < 1 || maximum > 100 || role == "owner" {
		return "", errors.New("invitación inválida")
	}
	config, err := a.loadChannelAdministration(channel)
	if err != nil {
		return "", err
	}
	found := false
	for _, r := range config.Roles {
		if r.ID == role {
			found = true
		}
	}
	if !found {
		return "", errors.New("rol desconocido")
	}
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	code := base64.RawURLEncoding.EncodeToString(buf)
	tx, err := a.db.Begin()
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	_, err = tx.Exec("INSERT INTO channel_invitation(code, channel_code, owner_code, role_id, expires_at, max_uses) VALUES (?, ?, ?, ?, ?, ?)", code, channel, owner, role, time.Now().Add(time.Duration(hours)*time.Hour).Unix(), maximum)
	if err != nil {
		return "", err
	}
	if _, err = tx.Exec("INSERT INTO channel_admin_activity(channel_code, actor_code, action, result) VALUES (?, ?, 'Creó invitación', 'confirmado')", channel, owner); err != nil {
		return "", err
	}
	return code, tx.Commit()
}

func (a *App) RevokeChannelInvitation(channel, code string) error {
	owner, ok := a.adminOwner(channel)
	if !ok {
		return errors.New("acceso denegado")
	}
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.Exec("UPDATE channel_invitation SET revoked = 1 WHERE channel_code = ? AND owner_code = ? AND code = ? AND revoked = 0", channel, owner, code)
	if err != nil {
		return err
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return errors.New("invitación no disponible")
	}
	if _, err = tx.Exec("INSERT INTO channel_admin_activity(channel_code, actor_code, action, result) VALUES (?, ?, 'Revocó invitación', 'confirmado')", channel, owner); err != nil {
		return err
	}
	return tx.Commit()
}

func (a *App) ListChannelInvitations(channel string) ([]ChannelInvitation, error) {
	owner, ok := a.adminOwner(channel)
	if !ok {
		return nil, errors.New("acceso denegado")
	}
	rows, err := a.db.Query("SELECT code, role_id, expires_at, uses, max_uses, revoked FROM channel_invitation WHERE channel_code = ? AND owner_code = ? ORDER BY expires_at DESC", channel, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []ChannelInvitation
	for rows.Next() {
		var invite ChannelInvitation
		if err := rows.Scan(&invite.ID, &invite.Role, &invite.Expires, &invite.Uses, &invite.Maximum, &invite.Revoked); err != nil {
			return nil, err
		}
		result = append(result, invite)
	}
	return result, rows.Err()
}
