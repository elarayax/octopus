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
	"time"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const VERCEL_URL = "https://server-chat-vercel.vercel.app/api"

type Message struct {
	ChannelCode string              `json:"channelCode,omitempty"`
	Sender      string              `json:"sender"`
	Text        string              `json:"text"`
	Kind        string              `json:"kind"`            // "text" o "image"
	Image       string              `json:"image,omitempty"` // data URL (solo kind=image)
	Time        string              `json:"time,omitempty"`
	ID          string              `json:"id,omitempty"`
	ReplyTo     string              `json:"replyTo,omitempty"`
	Reactions   map[string][]string `json:"reactions,omitempty"`
}

type Packet struct {
	Room          string `json:"room,omitempty"` // canal de conversación; Code identifica al emisor
	Type          string `json:"type"`           // "text", "audio", "hello", "avatar", "bye", "image", "video", "history_req", "history", "roster", "channel"
	Sender        string `json:"sender"`
	Text          string `json:"text,omitempty"`
	Audio         string `json:"audio,omitempty"`   // base64 encoded PCM chunk
	Code          string `json:"code,omitempty"`    // código fijo del equipo emisor
	Avatar        string `json:"avatar,omitempty"`  // base64 del WebP (estático o animado)
	Image         string `json:"image,omitempty"`   // base64 del WebP de chat
	History       string `json:"history,omitempty"` // JSON con mensajes para sincronizar
	HistoryPaging bool   `json:"historyPaging,omitempty"`
	HistoryAfter  int64  `json:"historyAfter,omitempty"`
	HistoryNext   int64  `json:"historyNext,omitempty"`
	HistoryPart   int    `json:"historyPart,omitempty"`
	HistoryParts  int    `json:"historyParts,omitempty"`
	Online        bool   `json:"online,omitempty"`  // roster: si el miembro está activo
	Channel       string `json:"channel,omitempty"` // JSON con ChannelInfo (solo el host)
	Video         string `json:"video,omitempty"`   // frame JPEG en base64 (videollamada)
	Kind          string `json:"kind,omitempty"`    // video: "cam" (por defecto) o "screen"
	MsgID         string `json:"msgId,omitempty"`   // text/image/reaction: uid del mensaje
	ReplyTo       string `json:"replyTo,omitempty"` // text/image: uid del mensaje respondido
	Emoji         string `json:"emoji,omitempty"`   // reaction
	Add           bool   `json:"add,omitempty"`
	Muted         bool   `json:"muted,omitempty"`    // call: micrófono silenciado
	Deafened      bool   `json:"deafened,omitempty"` // call: audio silenciado (ensordecido)
}

// ChannelInfo es la identidad del canal que muestra el header
type ChannelInfo struct {
	Nombre    string `json:"nombre"`
	Subtitulo string `json:"subtitulo"`
	Icono     string `json:"icono"`
}

// UserEntry es una fila de la lista de usuarios para la UI
type UserEntry struct {
	Name   string `json:"name"`
	Online bool   `json:"online"`
	Avatar string `json:"avatar"`
	Self   bool   `json:"self"`
}

type NodeInfo struct {
	Code      string `json:"code"`
	MultiAddr string `json:"multiAddr"`
}

type App struct {
	ctx              context.Context
	username         string
	myCode           string
	myPort           string
	isHost           bool
	peers            map[string]*PeerSession
	connectingPeers  map[string]bool
	onlineSet        map[string]bool // presencia por código (directorio vive en SQLite)
	voicePeers       map[string]bool // peers que anunciaron presencia en el canal de voz
	currentChannelID int             // canal activo (mensajes e identidad visibles)
	stopPoll         chan struct{}
	db               *sql.DB
	mu               sync.Mutex
	inCall           bool
	callMuted        bool
	callDeafened     bool
	callSet          map[string]bool
	unread           int
	notifyReady      bool
}

func NewApp() *App {
	return &App{
		username:        "Anónimo",
		peers:           make(map[string]*PeerSession),
		connectingPeers: make(map[string]bool),
		onlineSet:       make(map[string]bool),
		voicePeers:      make(map[string]bool),
		callSet:         make(map[string]bool),
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	if err := a.initDB(); err != nil {
		fmt.Println("Error inicializando base de datos SQLite:", err)
		return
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

func (a *App) SendMessage(text, replyTo string) string {
	channelID, channelCode := a.activeChannel()
	if channelID == 0 || channelCode == "" {
		return "Error: no hay un canal activo"
	}
	a.mu.Lock()
	currentUser := a.username
	code := a.myCode
	a.mu.Unlock()
	sessions := a.sessionsForChannel(channelCode)

	if len(sessions) == 0 {
		return "Error: No hay ningún peer conectado actualmente"
	}

	msgID := newMsgID()
	pkt := Packet{
		Type:    "text",
		Sender:  currentUser,
		Text:    text,
		Code:    code,
		Room:    channelCode,
		MsgID:   msgID,
		ReplyTo: replyTo,
	}

	data, err := json.Marshal(pkt)
	if err != nil {
		return "Error codificando mensaje"
	}

	if _, err := a.saveMessageFull(channelID, currentUser, text, "text", "", msgID, replyTo); err != nil {
		return "Error guardando el mensaje localmente: " + err.Error()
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
		runtime.EventsEmit(a.ctx, "receive_message", Message{ChannelCode: channelCode, Sender: currentUser, Text: text, ID: msgID, ReplyTo: replyTo})
		return "Enviado"
	}

	if err := a.removeUnsentMessage(channelID, msgID); err != nil {
		return "Error: no se pudo enviar ni retirar la copia local: " + err.Error()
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
	info, id := a.getCanalByCodigo(codigo)
	if id == 0 || id == a.currentChannelID {
		id = a.upsertCanal(codigo, info.Nombre, info.Subtitulo, info.Icono)
	}
	a.currentChannelID = id
	a.mu.Unlock()

	runtime.WindowSetTitle(a.ctx, info.Nombre)
	runtime.EventsEmit(a.ctx, "channel_info", info)
	runtime.EventsEmit(a.ctx, "channel_switched", codigo)
	return "OK"
}

// isOwnChannel indica si el código es el de este equipo (canal personal).
func (a *App) isOwnChannel(codigo string) bool {
	a.mu.Lock()
	my := a.myCode
	a.mu.Unlock()
	return codigo != "" && (codigo == my || codigo == getOrCreateFixedCode())
}

// leavePeer cierra la conexión con el canal (peer) indicado y avisa de que nos
// fuimos. Si no había conexión, solo emite peer_disconnected para que la UI
// limpie cualquier estado "conectando" que se haya quedado colgado.
func (a *App) leavePeer(codigo string) {
	a.mu.Lock()
	session, connected := a.peers[codigo]
	me, myName := a.myCode, a.username
	a.mu.Unlock()

	if connected {
		// Despedirse antes de cerrar: así el otro lado nos marca como
		// desconectados al instante (y lo retransmite al resto del canal).
		if session != nil && session.dc != nil && session.dc.ReadyState() == webrtc.DataChannelStateOpen {
			if raw, err := json.Marshal(Packet{Type: "bye", Sender: myName, Code: me}); err == nil {
				_ = session.dc.SendText(string(raw))
				// Cerrar de inmediato descartaría el mensaje aún en cola
				time.Sleep(150 * time.Millisecond)
			}
		}
		a.removePeer(codigo)
	}
	runtime.EventsEmit(a.ctx, "peer_disconnected", codigo)
}

// LeaveChannel abandona un canal: cierra la conexión con él y avisa a los
// demás. El canal y su historial se conservan en la lista (se puede volver a
// entrar con Play); para eliminarlos está DeleteChannel.
func (a *App) LeaveChannel(codigo string) string {
	codigo = strings.TrimSpace(codigo)
	if codigo == "" {
		return "Código vacío"
	}
	if codigo == "LOCAL" || a.isOwnChannel(codigo) {
		return "Este canal es tuyo: no hay conexión que abandonar."
	}
	a.leavePeer(codigo)
	return "OK"
}

// DeleteChannel abandona el canal (si estaba conectado) y lo elimina de este
// equipo junto con todo su historial. No afecta a los demás miembros. No se
// pueden borrar el canal LOCAL ni el canal personal.
func (a *App) DeleteChannel(codigo string) string {
	codigo = strings.TrimSpace(codigo)
	if codigo == "" {
		return "Código vacío"
	}
	if codigo == "LOCAL" {
		return "El canal local no se puede borrar."
	}
	if a.isOwnChannel(codigo) {
		return "No puedes borrar tu canal personal."
	}
	if a.db == nil {
		return "Error: la base de datos no está disponible"
	}
	id := a.canalIDByCodigo(codigo)
	if id == 0 {
		return "El canal ya no existe."
	}

	// Primero cortar la conexión, para que no lleguen mensajes nuevos a un
	// canal que se está borrando
	a.leavePeer(codigo)

	if err := a.deleteCanal(id); err != nil {
		return "Error borrando el canal: " + err.Error()
	}

	a.mu.Lock()
	wasCurrent := a.currentChannelID == id
	var info ChannelInfo
	var newCode string
	if wasCurrent {
		// El canal visible desapareció: pasar al más reciente que quede
		a.currentChannelID, newCode = a.fallbackCanal()
		info = a.channelInfoByID(a.currentChannelID)
	}
	a.mu.Unlock()

	if wasCurrent {
		runtime.WindowSetTitle(a.ctx, info.Nombre)
		runtime.EventsEmit(a.ctx, "channel_info", info)
		runtime.EventsEmit(a.ctx, "channel_switched", newCode)
	}
	return "OK"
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
	_, code := a.activeChannel()
	return code
}

// activeChannel captura la selección una sola vez para cada operación.
func (a *App) activeChannel() (int, string) {
	a.mu.Lock()
	id := a.currentChannelID
	a.mu.Unlock()
	if a.db == nil || id == 0 {
		return 0, ""
	}
	var code string
	if err := a.db.QueryRow(`SELECT codigo FROM canal WHERE id = ?`, id).Scan(&code); err != nil {
		return 0, ""
	}
	return id, code
}

func (a *App) isActiveChannel(id int) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return id != 0 && a.currentChannelID == id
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
	a.mu.Unlock()

	users := []UserEntry{{Name: own, Online: true, Avatar: a.avatarDataURL(), Self: true}}

	var activos, inactivos []UserEntry
	for _, m := range a.getMiembros() {
		if m.Codigo == ownCode || m.Nombre == own {
			continue
		}
		avatar := ""
		if m.Avatar != "" {
			avatar = "data:image/webp;base64," + m.Avatar
		}
		entry := UserEntry{Name: m.Nombre, Online: online[m.Codigo], Avatar: avatar}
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
	id, _ := a.activeChannel()
	return a.channelInfoByID(id)
}

func (a *App) channelInfoByID(id int) ChannelInfo {
	if a.db == nil || id == 0 {
		return ChannelInfo{Nombre: "Chat P2P", Subtitulo: "Texto & Voz en Vivo", Icono: "🐙"}
	}
	var info ChannelInfo
	if err := a.db.QueryRow(`
		SELECT nombre, subtitulo, icono FROM canal WHERE id = ?
	`, id).Scan(&info.Nombre, &info.Subtitulo, &info.Icono); err != nil {
		return ChannelInfo{Nombre: "Chat P2P", Subtitulo: "Texto & Voz en Vivo", Icono: "🐙"}
	}
	return info
}

// SetChannelInfo guarda la identidad del canal activo y, si somos host,
// la comparte con los peers
func (a *App) SetChannelInfo(nombre, subtitulo, icono string) ChannelInfo {
	id, channelCode := a.activeChannel()
	info := a.channelInfoByID(id)
	if v := strings.TrimSpace(nombre); v != "" {
		info.Nombre = v
	}
	info.Subtitulo = strings.TrimSpace(subtitulo)
	if v := strings.TrimSpace(icono); v != "" {
		info.Icono = v
	}
	a.updateCanalInfo(id, info.Nombre, info.Subtitulo, info.Icono)

	a.mu.Lock()
	isHost := channelCode != "" && channelCode == a.myCode
	a.mu.Unlock()
	runtime.WindowSetTitle(a.ctx, info.Nombre)
	runtime.EventsEmit(a.ctx, "channel_info", info)
	if isHost {
		a.broadcastChannelInfo(info, channelCode)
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
