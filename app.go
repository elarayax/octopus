package main

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"sync"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const VERCEL_URL = "https://server-chat-vercel.vercel.app/api"

type Message struct {
	ChannelCode string          `json:"channelCode,omitempty"`
	ID          int64           `json:"id,omitempty"`
	Own         bool            `json:"own,omitempty"`
	Edited      bool            `json:"edited,omitempty"`
	Sender      string          `json:"sender"`
	Text        string          `json:"text"`
	Kind        string          `json:"kind"`            // "text" o "image"
	Image       string          `json:"image,omitempty"` // data URL (solo kind=image)
	Time        string          `json:"time,omitempty"`
	File        *ChatAttachment `json:"file,omitempty"`
}

type Packet struct {
	MsgID         string `json:"msgId,omitempty"`
	HistoryPaging bool   `json:"historyPaging,omitempty"`
	HistoryAfter  int64  `json:"historyAfter,omitempty"`
	HistoryNext   int64  `json:"historyNext,omitempty"`
	HistoryPart   int    `json:"historyPart,omitempty"`
	HistoryParts  int    `json:"historyParts,omitempty"`
	Type          string `json:"type"` // text/audio/hello/avatar/bye/image/history/roster/channel/voice_join/voice_leave
	Sender        string `json:"sender"`
	Text          string `json:"text,omitempty"`
	Audio         string `json:"audio,omitempty"` // base64 encoded PCM chunk
	Video         string `json:"video,omitempty"`
	Kind          string `json:"kind,omitempty"`
	Room          string `json:"room,omitempty"`
	VoiceSpace    string `json:"voiceSpace,omitempty"`
	Status        string `json:"status,omitempty"`
	Muted         bool   `json:"muted,omitempty"`
	Deafened      bool   `json:"deafened,omitempty"`
	AdminMuted    bool   `json:"adminMuted,omitempty"`
	AdminDeafened bool   `json:"adminDeafened,omitempty"`
	Code          string `json:"code,omitempty"`    // código fijo del equipo emisor
	Avatar        string `json:"avatar,omitempty"`  // base64 del WebP (estático o animado)
	Image         string `json:"image,omitempty"`   // base64 del WebP de chat
	History       string `json:"history,omitempty"` // JSON con mensajes para sincronizar
	Online        bool   `json:"online,omitempty"`  // roster: si el miembro está activo
	Channel       string `json:"channel,omitempty"` // JSON con ChannelInfo (solo el host)
}

// ChannelInfo es la identidad del canal que muestra el header
type ChannelInfo struct {
	Nombre    string `json:"nombre"`
	Subtitulo string `json:"subtitulo"`
	Icono     string `json:"icono"`
}

// UserEntry es una fila de la lista de usuarios para la UI
type UserEntry struct {
	Name          string `json:"name"`
	Online        bool   `json:"online"`
	Avatar        string `json:"avatar"`
	Self          bool   `json:"self"`
	Code          string `json:"code,omitempty"`
	VoiceStatus   string `json:"voiceStatus,omitempty"`
	VoiceMuted    bool   `json:"voiceMuted,omitempty"`
	VoiceDeafened bool   `json:"voiceDeafened,omitempty"`
	VoiceSpace    string `json:"voiceSpace,omitempty"`
	AdminMuted    bool   `json:"adminMuted,omitempty"`
	AdminDeafened bool   `json:"adminDeafened,omitempty"`
}

type NodeInfo struct {
	Code      string `json:"code"`
	MultiAddr string `json:"multiAddr"`
}

type App struct {
	ctx               context.Context
	username          string
	myCode            string
	myPort            string
	isHost            bool
	peers             map[string]*PeerSession
	connectingPeers   map[string]bool
	onlineSet         map[string]bool   // presencia por código (directorio vive en SQLite)
	voicePeers        map[string]Packet // anuncios de entrada y disponibilidad en voz
	voiceRoomID       int
	voiceRoomCode     string
	voiceSpace        string
	voiceCatalogs     map[string][]VoiceSpace
	voiceRequests     map[string]*voiceRequest
	memberRoles       map[string]map[string]MemberRole
	adminTextCatalogs map[string]string
	adminTextReplies  map[string]chan string
	voiceRestrictions map[string]voiceRestriction
	voiceReservations map[string]voiceReservation
	voiceAvailability string
	voiceMuted        bool
	voiceDeafened     bool
	currentChannelID  int // canal activo (mensajes e identidad visibles)
	directCode        string
	directSessions    map[string]*directSession
	db                *sql.DB
	mu                sync.Mutex
}

func NewApp() *App {
	return &App{
		username:        "Anónimo",
		peers:           make(map[string]*PeerSession),
		connectingPeers: make(map[string]bool),
		onlineSet:       make(map[string]bool),
		voicePeers:      make(map[string]Packet),
		directSessions:  make(map[string]*directSession),
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	if err := a.initDB(); err != nil {
		fmt.Println("Error inicializando base de datos SQLite:", err)
		return
	}
	a.directCode = getOrCreateFixedCode()
	for _, code := range []string{"LOCAL", a.directCode} {
		if config, err := a.loadChannelAdministration(code); err == nil {
			if a.voiceCatalogs == nil {
				a.voiceCatalogs = make(map[string][]VoiceSpace)
			}
			a.voiceCatalogs[code] = adminVoiceSpaces(config)
		}
	}
	// Restaurar el nombre de usuario guardado de la sesión anterior
	if saved := a.getSetting("username"); strings.TrimSpace(saved) != "" {
		a.username = saved
		fmt.Println("Nombre de usuario restaurado:", a.username)
	}
	// Restaurar la identidad del canal (título de la ventana)
	if info := a.GetChannelInfo(); info.Nombre != "" {
		runtime.WindowSetTitle(a.ctx, info.Nombre)
	}
	if a.directCode != "" {
		go a.pollMailbox(ctx.Done(), a.directCode)
		go a.pollDirectOutbox(ctx)
	}
}

func (a *App) SetUsername(name string) string {
	a.mu.Lock()
	a.username = strings.TrimSpace(name)
	if a.username == "" {
		a.username = "Anónimo"
	}
	username := a.username
	a.mu.Unlock()

	// Persistir en SQLite para restaurarlo al iniciar el programa
	a.saveSetting("username", username)
	// Avisar a los peers conectados del nuevo nombre
	a.broadcastHello()
	return username
}

func (a *App) GetUsername() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.username
}

func (a *App) SendMessage(text string) string {
	a.mu.Lock()
	currentUser := a.username
	channel := a.currentChannelCodeLocked()
	code := a.myCode
	sessions := make([]*PeerSession, 0, len(a.peers))
	for _, s := range a.peers {
		if s.channelCode == channel {
			sessions = append(sessions, s)
		}
	}
	a.mu.Unlock()

	if len(sessions) == 0 {
		return "Error: No hay ningún peer conectado actualmente"
	}

	pkt := Packet{
		MsgID:  newChannelMessageID(),
		Room:   channel,
		Type:   "text",
		Sender: currentUser,
		Text:   text,
		Code:   code,
	}

	data, err := json.Marshal(pkt)
	if err != nil {
		return "Error codificando mensaje"
	}

	sent := 0
	for _, s := range sessions {
		if s.dc != nil && s.dc.ReadyState() == webrtc.DataChannelStateOpen {
			if err := s.dc.SendText(string(data)); err == nil {
				sent++
			}
		}
	}

	if sent > 0 {
		a.receiveOwnChatMessage(currentUser, "text", text, pkt.MsgID, channel)
		return "Enviado"
	}

	return "Error: No se pudo enviar el mensaje a los peers conectados"
}

func (a *App) GetMyCode() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.myCode
}

// SwitchToCanal cambia al canal indicado (por su código) sin crear una nueva
// conexión. Si el canal no existe, lo crea vacío con valores por defecto.
func (a *App) SwitchToCanal(codigo string) string {
	if codigo == "" {
		return "Código vacío"
	}
	a.mu.Lock()
	if a.db != nil {
		if _, err := a.db.Exec(`DELETE FROM canales_abandonados WHERE codigo = ?`, codigo); err != nil {
			a.mu.Unlock()
			return "No se pudo recuperar el canal."
		}
	}
	info, id := a.getCanalByCodigo(codigo)
	if id == 0 || id == a.currentChannelID {
		id = a.upsertCanal(codigo, info.Nombre, info.Subtitulo, info.Icono)
	}
	if previous := a.currentChannelCodeLocked(); previous != "" && previous != codigo {
		a.cancelVoiceRequestsLocked(previous)
	}
	a.currentChannelID = id
	a.mu.Unlock()

	runtime.WindowSetTitle(a.ctx, info.Nombre)
	runtime.EventsEmit(a.ctx, "channel_info", info)
	runtime.EventsEmit(a.ctx, "channel_switched", codigo)
	return "OK"
}

// LeaveChannel retira el canal de la lista local y conserva su historial.
func (a *App) LeaveChannel(code string) error {
	personalCode := a.GetPersonalChannelCode()
	if code == "" || code == "LOCAL" || code == personalCode {
		return fmt.Errorf("no puedes abandonar tu canal personal")
	}

	a.mu.Lock()
	if a.db == nil || a.currentChannelCodeLocked() != code || a.connectingPeers[code] {
		a.mu.Unlock()
		return fmt.Errorf("el canal ya no está seleccionado o se está conectando")
	}

	fallbackCode := personalCode
	info, id := a.getCanalByCodigo(fallbackCode)
	if id == a.currentChannelID {
		fallbackCode = "LOCAL"
		info, id = a.getCanalByCodigo(fallbackCode)
	}
	if id == 0 || id == a.currentChannelID {
		a.mu.Unlock()
		return fmt.Errorf("no se encontró el canal local")
	}
	if _, err := a.db.Exec(`INSERT OR IGNORE INTO canales_abandonados (codigo) VALUES (?)`, code); err != nil {
		a.mu.Unlock()
		return fmt.Errorf("no se pudo quitar el canal de la lista: %w", err)
	}
	a.currentChannelID = id
	a.isHost = a.myCode != "" && a.myCode == fallbackCode
	a.mu.Unlock()

	a.removePeer(code)
	runtime.WindowSetTitle(a.ctx, info.Nombre)
	runtime.EventsEmit(a.ctx, "channel_info", info)
	runtime.EventsEmit(a.ctx, "channel_switched", fallbackCode)
	runtime.EventsEmit(a.ctx, "peer_disconnected", code)
	return nil
}

func (a *App) GetNodeInfo() NodeInfo {
	a.mu.Lock()
	defer a.mu.Unlock()
	return NodeInfo{
		Code:      a.myCode,
		MultiAddr: a.myCode,
	}
}

// GetCurrentChannelCode devuelve el código del canal seleccionado actualmente.
func (a *App) GetCurrentChannelCode() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.currentChannelCodeLocked()
}

func (a *App) currentChannelCodeLocked() string {
	if a.db == nil || a.currentChannelID == 0 {
		return ""
	}
	var code string
	if err := a.db.QueryRow(`SELECT codigo FROM canal WHERE id = ?`, a.currentChannelID).Scan(&code); err != nil {
		return ""
	}
	return code
}

// GetPersonalChannelCode devuelve el ID fijo de este equipo sin iniciar el servidor.
func (a *App) GetPersonalChannelCode() string {
	return getOrCreateFixedCode()
}

// GetUsers devuelve la lista de usuarios: tú primero, luego los miembros del
// canal (directorio persistente en SQLite): activos primero, inactivos después
func (a *App) GetUsers() []UserEntry {
	a.mu.Lock()
	own := a.username
	ownCode := a.myCode
	online := make(map[string]bool, len(a.onlineSet))
	for k, v := range a.onlineSet {
		online[k] = v
	}
	room := a.currentChannelCodeLocked()
	voiceMembers := make(map[string]Packet, len(a.voicePeers))
	for code, member := range a.voicePeers {
		if member.Room == "" || member.Room == room {
			voiceMembers[code] = member
		}
	}
	a.mu.Unlock()

	users := []UserEntry{{Name: own, Online: true, Avatar: a.avatarDataURL(), Self: true}}

	var activos, inactivos []UserEntry
	for _, m := range a.getMiembros() {
		if m.Codigo == ownCode || m.Codigo == a.directCode {
			continue
		}
		avatar := ""
		if m.Avatar != "" {
			avatar = "data:image/webp;base64," + m.Avatar
		}
		voice := voiceMembers[m.Codigo]
		entry := UserEntry{
			Name: m.Nombre, Online: online[m.Codigo], Avatar: avatar, Code: m.Codigo,
			VoiceStatus: voice.Status, VoiceMuted: voice.Muted, VoiceDeafened: voice.Deafened, VoiceSpace: voice.VoiceSpace,
			AdminMuted: voice.AdminMuted, AdminDeafened: voice.AdminDeafened,
		}
		if entry.Online {
			activos = append(activos, entry)
		} else {
			inactivos = append(inactivos, entry)
		}
	}

	// Conocidos de mensajes antiguos que no están en el directorio
	seen := map[string]bool{own: true}
	for _, u := range activos {
		seen[u.Name] = true
	}
	for _, u := range inactivos {
		seen[u.Name] = true
	}
	if a.db != nil {
		rows, err := a.db.Query(`SELECT nombre FROM usuario`)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var n string
				if rows.Scan(&n) == nil && n != "" && !seen[n] {
					seen[n] = true
					inactivos = append(inactivos, UserEntry{Name: n, Online: false})
				}
			}
		}
	}

	return append(users, append(activos, inactivos...)...)
}

// GetChannelInfo devuelve la identidad del canal activo (desde SQLite)
func (a *App) GetChannelInfo() ChannelInfo {
	if a.db == nil || a.currentChannelID == 0 {
		return ChannelInfo{Nombre: personalChannelName, Subtitulo: personalChannelSubtitle, Icono: personalChannelIcon}
	}
	var info ChannelInfo
	if err := a.db.QueryRow(`
		SELECT nombre, subtitulo, icono FROM canal WHERE id = ?
	`, a.currentChannelID).Scan(&info.Nombre, &info.Subtitulo, &info.Icono); err != nil {
		return ChannelInfo{Nombre: personalChannelName, Subtitulo: personalChannelSubtitle, Icono: personalChannelIcon}
	}
	return info
}

// SetChannelInfo guarda la identidad del canal activo y, si somos host,
// la comparte con los peers
func (a *App) SetChannelInfo(nombre, subtitulo, icono string) ChannelInfo {
	info := a.GetChannelInfo()
	a.mu.Lock()
	code := a.currentChannelCodeLocked()
	a.mu.Unlock()
	if _, ok := a.adminOwner(code); !ok {
		return info
	}
	if v := strings.TrimSpace(nombre); v != "" {
		info.Nombre = v
	}
	info.Subtitulo = strings.TrimSpace(subtitulo)
	if v := strings.TrimSpace(icono); v != "" {
		info.Icono = v
	}
	a.updateCanalInfo(a.currentChannelID, info.Nombre, info.Subtitulo, info.Icono)

	a.mu.Lock()
	isHost := a.isHost
	a.mu.Unlock()
	runtime.WindowSetTitle(a.ctx, info.Nombre)
	runtime.EventsEmit(a.ctx, "channel_info", info)
	if isHost {
		a.broadcastChannelInfo(info)
	}
	return info
}

// SetChannelIconFromDialog elige una imagen, la optimiza y la usa como ícono
// del canal activo (devuelve "Enviado", "" si cancela, o error)
func (a *App) SetChannelIconFromDialog() string {
	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Elegir ícono del canal",
		Filters: []runtime.FileFilter{
			{DisplayName: "Imágenes (PNG, JPG, GIF, WebP)", Pattern: "*.png;*.jpg;*.jpeg;*.gif;*.webp"},
		},
	})
	if err != nil || path == "" {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "Error: no se pudo leer el archivo"
	}
	// Icono pequeño: 64px, máximo 100 KB
	optimized, err := processImage(data, 64, 100*1024)
	if err != nil {
		return "Error: " + err.Error()
	}
	b64 := base64.StdEncoding.EncodeToString(optimized)
	info := a.GetChannelInfo()
	info.Icono = "data:image/webp;base64," + b64
	a.SetChannelInfo(info.Nombre, info.Subtitulo, info.Icono)
	return info.Icono
}
