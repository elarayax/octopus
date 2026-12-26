package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// vercelClient deshabilita keep-alives para evitar el error
// "Unsolicited response received on idle HTTP channel" que ocurre
// cuando Vercel cierra conexiones inactivas y Go intenta reutilizarlas.
var vercelClient = &http.Client{
	Transport: &http.Transport{
		DisableKeepAlives: true,
	},
	Timeout: 10 * time.Second,
}

type PeerSession struct {
	id                string
	channelCode       string
	historyMu         sync.Mutex
	historyAssembly   channelHistoryAssembly
	pc                *webrtc.PeerConnection
	dc                *webrtc.DataChannel // texto: fiable y ordenado
	dca               *webrtc.DataChannel // audio: no fiable, sin orden (baja latencia)
	dcv               *webrtc.DataChannel // video: no fiable, sin orden (frames JPEG)
	voiceRequestTimes []time.Time
}

func generateRoomCode() string {
	const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	for i := range b {
		b[i] = chars[int(b[i])%len(chars)]
	}
	return string(b)
}

// codeFromKey deriva un código de 6 caracteres del hash de la identidad
func codeFromKey(keyData []byte) string {
	h := sha256.Sum256(keyData)
	const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	var sb strings.Builder
	for i := 0; i < 6; i++ {
		sb.WriteByte(chars[int(h[i])%len(chars)])
	}
	return sb.String()
}

func persistCode(codePath, code string) string {
	_ = os.WriteFile(codePath, []byte(code), 0600)
	return code
}

// getOrCreateFixedCode devuelve el código fijo del equipo (por usuario del SO).
// Es estable: NO cambia aunque cambie el puerto, la red o el nombre de usuario.
var fixedCodeMu sync.Mutex

func getOrCreateFixedCode() string {
	fixedCodeMu.Lock()
	defer fixedCodeMu.Unlock()

	homeDir, err := os.UserHomeDir()
	if err != nil {
		return generateRoomCode()
	}

	configDir := filepath.Join(homeDir, ".chat_p2p")
	_ = os.MkdirAll(configDir, 0700)

	codePath := filepath.Join(configDir, "fixed_code.txt")
	keyPath := filepath.Join(configDir, "identity.key")

	// 1. Ya existe un código global para este equipo
	if data, err := os.ReadFile(codePath); err == nil {
		if code := strings.ToUpper(strings.TrimSpace(string(data))); len(code) == 6 {
			return code
		}
	}

	// 2. Migración: adoptar el código viejo por-puerto que los amigos ya
	//    conocen (fixed_code_*.txt, en orden: 8080 primero)
	if matches, _ := filepath.Glob(filepath.Join(configDir, "fixed_code_*.txt")); len(matches) > 0 {
		for _, m := range matches {
			if data, err := os.ReadFile(m); err == nil {
				if code := strings.ToUpper(strings.TrimSpace(string(data))); len(code) == 6 {
					return persistCode(codePath, code)
				}
			}
		}
	}

	// 3. Existe identidad global: derivar el código de ella (determinista)
	if keyData, err := os.ReadFile(keyPath); err == nil && len(keyData) > 0 {
		return persistCode(codePath, codeFromKey(keyData))
	}

	// 4. Migración de identidades antiguas por-puerto
	if matches, _ := filepath.Glob(filepath.Join(configDir, "identity_*.key")); len(matches) > 0 {
		for _, m := range matches {
			if keyData, err := os.ReadFile(m); err == nil && len(keyData) > 0 {
				// Conservar la identidad como la nueva global
				_ = os.WriteFile(keyPath, keyData, 0600)
				return persistCode(codePath, codeFromKey(keyData))
			}
		}
	}

	// 5. Primera vez en este equipo: crear identidad nueva y derivar el código
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return persistCode(codePath, generateRoomCode())
	}
	_ = os.WriteFile(keyPath, key, 0600)
	return persistCode(codePath, codeFromKey(key))
}

// newPeerConnection crea la conexión con el tope de mensaje SCTP ampliado
// (64 KB por defecto -> 4 MB) para que quepan imágenes y el historial
func newPeerConnection() (*webrtc.PeerConnection, error) {
	s := webrtc.SettingEngine{}
	s.SetSCTPMaxMessageSize(4 * 1024 * 1024)
	api := webrtc.NewAPI(webrtc.WithSettingEngine(s))
	return api.NewPeerConnection(getRTCConfig())
}

func getRTCConfig() webrtc.Configuration {
	config := webrtc.Configuration{
		ICEServers: []webrtc.ICEServer{
			{
				URLs: []string{
					"stun:stun.l.google.com:19302",
					"stun:stun1.l.google.com:19302",
					"stun:stun2.l.google.com:19302",
				},
			},
		},
	}
	turnURL := os.Getenv("OCTOPUS_TURN_URL")
	turnUser := os.Getenv("OCTOPUS_TURN_USERNAME")
	turnPassword := os.Getenv("OCTOPUS_TURN_PASSWORD")
	if (strings.HasPrefix(turnURL, "turn:") || strings.HasPrefix(turnURL, "turns:")) &&
		turnUser != "" && turnPassword != "" {
		config.ICEServers = append(config.ICEServers, webrtc.ICEServer{
			URLs: []string{turnURL}, Username: turnUser, Credential: turnPassword,
		})
	}
	return config
}

const (
	personalChannelName     = "Canal personal"
	personalChannelSubtitle = "Texto y voz en vivo"
	personalChannelIcon     = "🐙"
)

func (a *App) StartServer(port string) string {
	a.mu.Lock()
	a.myPort = port
	a.isHost = true
	a.myCode = a.directCode
	if a.myCode == "" {
		a.myCode = getOrCreateFixedCode()
	}
	code := a.myCode
	a.currentChannelID = a.upsertCanal(code, personalChannelName, personalChannelSubtitle, personalChannelIcon)
	a.mu.Unlock()

	info := a.GetChannelInfo()
	a.SetChannelInfo(info.Nombre, info.Subtitulo, info.Icono)
	runtime.EventsEmit(a.ctx, "channel_switched", code)

	return fmt.Sprintf("Servidor activo con ID Fijo: %s", code)
}

func (a *App) pollMailbox(stopChan <-chan struct{}, code string) {
	ticker := time.NewTicker(1500 * time.Millisecond)
	defer ticker.Stop()

	for {
		select {
		case <-stopChan:
			return
		case <-ticker.C:
			resp, err := vercelClient.Get(fmt.Sprintf("%s?for=%s", VERCEL_URL, code))
			if err != nil {
				continue
			}

			body, err := io.ReadAll(resp.Body)
			_ = resp.Body.Close()
			if err != nil || resp.StatusCode != http.StatusOK {
				continue
			}

			var res struct {
				Messages []struct {
					From string `json:"from"`
					Type string `json:"type"`
					SDP  string `json:"sdp"`
				} `json:"messages"`
			}
			if err := json.Unmarshal(body, &res); err != nil {
				continue
			}

			for _, m := range res.Messages {
				if a.routeDirectSignal(m.From, m.Type, m.SDP) || a.GetMyCode() == "" {
					continue
				}
				if m.Type == "offer" {
					go a.handleIncomingOffer(m.From, m.SDP)
				} else if m.Type == "answer" {
					go a.handleIncomingAnswer(m.From, m.SDP)
				}
			}
		}
	}
}

func (a *App) setupDataChannel(remoteID string, dc *webrtc.DataChannel) {
	isChat := dc.Label() == "chat"

	dc.OnOpen(func() {
		if isChat {
			runtime.EventsEmit(a.ctx, "peer_connected", remoteID)
			// Handshake: presentarse (nombre) y compartir el avatar propio
			a.sendHello(dc)
			a.sendVoiceRoster(remoteID, dc)
			a.sendVoiceSpaces(remoteID)
			a.sendAdminTextCatalog(remoteID)
			a.sendMemberRolesTo(dc)
			a.sendAvatarTo(dc)
			// Presentarle también los demás usuarios conocidos (topología
			// estrella: los clientes no se hablan directo entre ellos)
			a.sendKnownPeersTo(dc)
			// Sincronizar historiales: ambos lados piden y responden
			if raw, err := json.Marshal(Packet{Type: "history_req", Code: a.myCode, Room: a.peerChannel(remoteID), HistoryPaging: true}); err == nil {
				_ = dc.SendText(string(raw))
			}
			// El host comparte la identidad del canal
			a.mu.Lock()
			isHost := a.isHost
			a.mu.Unlock()
			if isHost {
				a.broadcastChannelInfo(a.GetChannelInfo())
			}
		}
	})

	dc.OnMessage(func(msg webrtc.DataChannelMessage) {
		var pkt Packet
		if err := json.Unmarshal(msg.Data, &pkt); err == nil {
			if isChat && a.handleAdminTextPacket(remoteID, dc, pkt) {
				return
			}
			if isChat {
				a.mu.Lock()
				host, channel := a.isHost, a.myCode
				a.mu.Unlock()
				if host {
					if _, err := a.loadChannelAdministration(channel); err == nil {
						switch pkt.Type {
						case "text", "", "image", "file", "history", "history_req":
							return
						}
					}
				}
			}
			if pkt.Type == "member_roles" {
				if isChat {
					a.receiveMemberRoles(remoteID, pkt)
				}
				return
			}
			if pkt.Type == "voice_moderation" {
				if isChat {
					a.receiveVoiceModeration(remoteID, pkt)
				}
				return
			}
			if dc.Label() == "chat" && (a.handleSharedVoicePacket(remoteID, dc, pkt) || a.handleVoiceSpacePacket(remoteID, dc, pkt)) {
				return
			}
			if pkt.Type == "audio" {
				a.receiveVoiceAudio(remoteID, pkt)
				return
			}
			if pkt.Type == "voice_join" || pkt.Type == "voice_leave" {
				if isChat {
					a.receiveVoicePresence(remoteID, pkt)
				}
				return
			}
			if dc.Label() == "video" || pkt.Type == "video" {
				if dc.Label() == "video" && pkt.Type == "video" {
					a.receiveVideo(remoteID, pkt)
				}
				return
			}
			if pkt.Type == "file" {
				if file, _ := decodeChatAttachment(pkt.Text); !isChat || file == nil {
					return
				}
			}
			if isChat && (pkt.Type == "history_req" || pkt.Type == "history") {
				a.handleChannelHistoryPacket(remoteID, pkt)
				return
			}
			a.handlePacket(remoteID, pkt)

			// Retransmitir a los demás peers por el canal adecuado
			a.mu.Lock()
			source := a.peers[remoteID]
			for id, session := range a.peers {
				if id == remoteID || source == nil || session.channelCode != source.channelCode {
					continue
				}
				ch := session.dc
				if ch != nil && ch.ReadyState() == webrtc.DataChannelStateOpen {
					_ = ch.SendText(string(msg.Data))
				}
			}
			a.mu.Unlock()
		}
	})

	dc.OnClose(func() {
		if isChat {
			a.removePeer(remoteID)
			runtime.EventsEmit(a.ctx, "peer_disconnected", remoteID)
		}
	})
}

// sendHello se presenta ante un peer (nombre + código fijo)
func (a *App) sendHello(dc *webrtc.DataChannel) {
	a.mu.Lock()
	pkt := Packet{Type: "hello", Sender: a.username, Code: a.myCode}
	a.mu.Unlock()
	if raw, err := json.Marshal(pkt); err == nil {
		_ = dc.SendText(string(raw))
	}
}

// broadcastHello reenvía la presentación a todos los peers (tras cambiar de nombre)
func (a *App) broadcastHello() {
	a.mu.Lock()
	sessions := make([]*PeerSession, 0, len(a.peers))
	for _, s := range a.peers {
		sessions = append(sessions, s)
	}
	a.mu.Unlock()

	for _, s := range sessions {
		if s.dc != nil && s.dc.ReadyState() == webrtc.DataChannelStateOpen {
			a.sendHello(s.dc)
		}
	}
}

// sendKnownPeersTo envía a un peer recién conectado el directorio COMPLETO del
// canal (todos los que alguna vez se han conectado), con su estado de presencia
func (a *App) sendKnownPeersTo(dc *webrtc.DataChannel) {
	a.mu.Lock()
	myCode := a.myCode
	online := make(map[string]bool, len(a.onlineSet))
	for k, v := range a.onlineSet {
		online[k] = v
	}
	a.mu.Unlock()

	for _, m := range a.getMiembros() {
		if m.Codigo == myCode {
			continue
		}
		pkt := Packet{Type: "roster", Sender: m.Nombre, Code: m.Codigo, Avatar: m.Avatar, Online: online[m.Codigo]}
		if raw, err := json.Marshal(pkt); err == nil {
			_ = dc.SendText(string(raw))
		}
	}
}

// broadcastChannelInfo envía la identidad del canal a todos los peers
func (a *App) broadcastChannelInfo(info ChannelInfo) {
	raw, err := json.Marshal(info)
	if err != nil {
		return
	}
	a.mu.Lock()
	myCode := a.myCode
	sessions := make([]*PeerSession, 0, len(a.peers))
	for _, s := range a.peers {
		sessions = append(sessions, s)
	}
	a.mu.Unlock()

	pkt, err := json.Marshal(Packet{Type: "channel", Code: myCode, Channel: string(raw)})
	if err != nil {
		return
	}

	for _, s := range sessions {
		if s.dc != nil && s.dc.ReadyState() == webrtc.DataChannelStateOpen {
			_ = s.dc.SendText(string(pkt))
		}
	}
}

// broadcastBye avisa a los demás peers que un usuario se fue
func (a *App) broadcastBye(code string) {
	a.mu.Lock()
	sessions := make([]*PeerSession, 0, len(a.peers))
	for _, s := range a.peers {
		sessions = append(sessions, s)
	}
	a.mu.Unlock()

	raw, err := json.Marshal(Packet{Type: "bye", Code: code})
	if err != nil {
		return
	}
	for _, s := range sessions {
		if s.dc != nil && s.dc.ReadyState() == webrtc.DataChannelStateOpen {
			_ = s.dc.SendText(string(raw))
		}
	}
}

// handlePacket procesa los paquetes de control y chat recibidos
func (a *App) handlePacket(remoteID string, pkt Packet) {
	// Identificar al emisor: su código fijo o, si falta, el del canal directo
	code := pkt.Code
	if code == "" {
		code = remoteID
	}

	switch pkt.Type {
	case "voice_join":
		if code != a.myCode {
			a.mu.Lock()
			previous, alreadyJoined := a.voicePeers[code]
			pkt.Code = code
			pkt.Status = normalizeVoiceAvailability(pkt.Status)
			pkt.Muted = pkt.Muted || pkt.Deafened
			a.voicePeers[code] = pkt
			a.mu.Unlock()
			if !alreadyJoined {
				runtime.EventsEmit(a.ctx, "voice_peer_joined", code)
			} else if previous.Status != pkt.Status || previous.Room != pkt.Room || previous.VoiceSpace != pkt.VoiceSpace ||
				previous.Muted != pkt.Muted || previous.Deafened != pkt.Deafened ||
				previous.AdminMuted != pkt.AdminMuted || previous.AdminDeafened != pkt.AdminDeafened {
				runtime.EventsEmit(a.ctx, "voice_peer_updated", code)
			}
		}

	case "voice_leave":
		if code != a.myCode {
			a.mu.Lock()
			member, wasJoined := a.voicePeers[code]
			wasJoined = wasJoined && member.VoiceSpace == pkt.VoiceSpace && (member.Room == "" || pkt.Room == "" || member.Room == pkt.Room)
			if wasJoined {
				delete(a.voicePeers, code)
			}
			a.mu.Unlock()
			if wasJoined {
				runtime.EventsEmit(a.ctx, "voice_peer_left", code)
			}
		}

	case "hello":
		if code == a.myCode {
			break
		}
		a.mu.Lock()
		a.onlineSet[code] = true
		a.mu.Unlock()
		a.upsertMiembro(code, pkt.Sender, "")
		runtime.EventsEmit(a.ctx, "peer_info", UserEntry{Name: pkt.Sender, Online: true})

	case "avatar":
		if code == a.myCode {
			break
		}
		a.mu.Lock()
		a.onlineSet[code] = true
		a.mu.Unlock()
		a.upsertMiembro(code, pkt.Sender, pkt.Avatar)
		runtime.EventsEmit(a.ctx, "peer_info", UserEntry{Name: pkt.Sender, Online: true, Avatar: "data:image/webp;base64," + pkt.Avatar})

	case "roster":
		// Directorio del canal reenviado por el host: registrar sin pisar
		// la presencia de un peer directo
		if code == a.myCode {
			break
		}
		a.mu.Lock()
		_, directo := a.peers[code]
		if pkt.Online || directo {
			a.onlineSet[code] = true
		}
		a.mu.Unlock()
		a.upsertMiembro(code, pkt.Sender, pkt.Avatar)
		avatar := ""
		if pkt.Avatar != "" {
			avatar = "data:image/webp;base64," + pkt.Avatar
		}
		runtime.EventsEmit(a.ctx, "peer_info", UserEntry{Name: pkt.Sender, Online: pkt.Online || directo, Avatar: avatar})

	case "bye":
		a.mu.Lock()
		delete(a.onlineSet, code)
		_, wasInVoice := a.voicePeers[code]
		delete(a.voicePeers, code)
		a.mu.Unlock()
		if wasInVoice {
			runtime.EventsEmit(a.ctx, "voice_peer_left", code)
		}
		runtime.EventsEmit(a.ctx, "peer_info", UserEntry{Name: "", Online: false})

	case "channel":
		// El host comparte la identidad del canal
		var info ChannelInfo
		if err := json.Unmarshal([]byte(pkt.Channel), &info); err == nil && info.Nombre != "" {
			a.mu.Lock()
			if a.db != nil {
				var left bool
				err := a.db.QueryRow(`SELECT EXISTS (SELECT 1 FROM canales_abandonados WHERE codigo = ?)`, code).Scan(&left)
				if err != nil || left {
					a.mu.Unlock()
					return
				}
			}
			a.currentChannelID = a.upsertCanal(code, info.Nombre, info.Subtitulo, info.Icono)
			a.updateCanalInfo(a.currentChannelID, info.Nombre, info.Subtitulo, info.Icono)
			a.mu.Unlock()
			runtime.WindowSetTitle(a.ctx, info.Nombre)
			runtime.EventsEmit(a.ctx, "channel_info", info)
			runtime.EventsEmit(a.ctx, "channel_switched", code)
		}

	case "image":
		a.receiveScopedChannelMessage(remoteID, pkt, "image", pkt.Image)

	case "file":
		a.receiveScopedChannelMessage(remoteID, pkt, "file", pkt.Text)

	case "history_req":
		// Responder con nuestro historial por el mismo canal
		a.mu.Lock()
		var dc *webrtc.DataChannel
		if s, ok := a.peers[remoteID]; ok {
			dc = s.dc
		}
		a.mu.Unlock()
		if dc != nil && dc.ReadyState() == webrtc.DataChannelStateOpen {
			raw, err := json.Marshal(Packet{Type: "history", History: a.exportHistory()})
			if err == nil {
				_ = dc.SendText(string(raw))
			}
		}

	case "history":
		if added := a.mergeHistory(pkt.History); added > 0 {
			fmt.Printf("Historial sincronizado: %d mensajes nuevos\n", added)
			runtime.EventsEmit(a.ctx, "history_synced", added)
		}

	default: // "text"
		if pkt.Code != "" && pkt.Code != a.myCode {
			a.mu.Lock()
			a.onlineSet[pkt.Code] = true
			a.mu.Unlock()
			a.upsertMiembro(pkt.Code, pkt.Sender, "")
		}
		a.receiveScopedChannelMessage(remoteID, pkt, "text", pkt.Text)
	}
}

func (a *App) handleIncomingOffer(fromPeerID, offerB64 string) {
	var authorized bool
	offerB64, authorized = a.authorizeChannelOffer(offerB64, fromPeerID)
	if !authorized {
		return
	}
	sdpBytes, err := base64.StdEncoding.DecodeString(offerB64)
	if err != nil {
		return
	}
	var offer webrtc.SessionDescription
	if err := json.Unmarshal(sdpBytes, &offer); err != nil {
		return
	}

	pc, err := newPeerConnection()
	if err != nil {
		return
	}

	session := &PeerSession{
		id: fromPeerID,
		pc: pc,
	}

	a.mu.Lock()
	session.channelCode = a.currentChannelCodeLocked()
	if a.isHost && a.myCode != "" {
		session.channelCode = a.myCode
	}
	if old, exists := a.peers[fromPeerID]; exists {
		if old.pc != nil {
			_ = old.pc.Close()
		}
	}
	a.peers[fromPeerID] = session
	a.mu.Unlock()

	pc.OnDataChannel(func(dc *webrtc.DataChannel) {
		a.mu.Lock()
		switch dc.Label() {
		case "audio":
			session.dca = dc
		case "video":
			session.dcv = dc
		case "chat":
			session.dc = dc
		default:
			a.mu.Unlock()
			return
		}
		a.mu.Unlock()
		a.setupDataChannel(fromPeerID, dc)
	})

	pc.OnICEConnectionStateChange(func(state webrtc.ICEConnectionState) {
		if state == webrtc.ICEConnectionStateDisconnected || state == webrtc.ICEConnectionStateFailed || state == webrtc.ICEConnectionStateClosed {
			a.removePeer(fromPeerID)
			runtime.EventsEmit(a.ctx, "peer_disconnected", fromPeerID)
		}
	})

	if err := pc.SetRemoteDescription(offer); err != nil {
		return
	}

	gatherComplete := webrtc.GatheringCompletePromise(pc)

	answer, err := pc.CreateAnswer(nil)
	if err != nil {
		return
	}

	if err := pc.SetLocalDescription(answer); err != nil {
		return
	}

	select {
	case <-gatherComplete:
	case <-time.After(5 * time.Second):
	}

	localAnswer := pc.LocalDescription()
	answerBytes, err := json.Marshal(localAnswer)
	if err != nil {
		return
	}
	answerB64 := base64.StdEncoding.EncodeToString(answerBytes)

	_ = a.sendSignal(fromPeerID, "answer", answerB64)
}

func (a *App) handleIncomingAnswer(fromPeerID, answerB64 string) {
	sdpBytes, err := base64.StdEncoding.DecodeString(answerB64)
	if err != nil {
		return
	}
	var answer webrtc.SessionDescription
	if err := json.Unmarshal(sdpBytes, &answer); err != nil {
		return
	}

	a.mu.Lock()
	session, exists := a.peers[fromPeerID]
	a.mu.Unlock()

	if exists && session.pc != nil && session.pc.RemoteDescription() == nil {
		_ = session.pc.SetRemoteDescription(answer)
	}
}

// sendSignal envía la señalización (offer/answer) al servidor de Vercel.
//
// Usa el MISMO cliente endurecido que el polling (vercelClient): sin
// keep-alives. Con el cliente por defecto de Go (http.Post) las conexiones
// se quedan en un pool ocioso; cuando Vercel cierra una de esas conexiones,
// Go la reutiliza para enviar la señal y el edge responde con un
// "400 Bad Request" sobre un canal que ya está inactivo, provocando el error
//
//	Unsolicited response received on idle HTTP channel
//
// Además valida el código de respuesta (antes se ignoraba: un 400 se
// tomaba por éxito y la app se quedaba esperando una conexión imposible)
// y reintenta ante fallos transitorios del edge.
func (a *App) sendSignal(to, sigType, sdp string) error {
	a.mu.Lock()
	from := a.myCode
	a.mu.Unlock()

	return postSignal(from, to, sigType, sdp)
}

func postSignal(from, to, sigType, sdp string) error {
	payload := map[string]string{
		"to":   to,
		"from": from,
		"type": sigType,
		"sdp":  sdp,
	}
	data, _ := json.Marshal(payload)

	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		if attempt > 0 {
			// Espera creciente entre reintentos (el edge puede estar saturado)
			time.Sleep(time.Duration(attempt) * 500 * time.Millisecond)
		}

		resp, err := vercelClient.Post(VERCEL_URL, "application/json", bytes.NewBuffer(data))
		if err != nil {
			lastErr = err
			continue
		}

		body, readErr := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if readErr != nil {
			lastErr = readErr
			continue
		}

		if resp.StatusCode == http.StatusOK {
			return nil
		}

		lastErr = fmt.Errorf("el servidor respondió %d: %s",
			resp.StatusCode, strings.TrimSpace(string(body)))

		// Un 4xx (salvo 429) significa que el payload es inválido:
		// reintentar no va a ayudar.
		if resp.StatusCode >= 400 && resp.StatusCode < 500 && resp.StatusCode != http.StatusTooManyRequests {
			return lastErr
		}
	}

	return lastErr
}

func (a *App) removePeer(id string) {
	a.mu.Lock()
	a.cancelVoiceRequestsLocked(id)
	delete(a.voiceReservations, id)
	delete(a.connectingPeers, id)
	var remaining int
	_, wasInVoice := a.voicePeers[id]
	delete(a.voicePeers, id)
	delete(a.voiceRestrictions, id)
	if s, exists := a.peers[id]; exists {
		if s.pc != nil {
			_ = s.pc.Close()
		}
		delete(a.peers, id)
	}
	remaining = len(a.peers)
	delete(a.onlineSet, id)
	if remaining == 0 {
		// Sin peers directos ya no llegamos a nadie: nadie está activo.
		// El directorio (nombres y avatares) se conserva en SQLite.
		a.onlineSet = make(map[string]bool)
	}
	a.mu.Unlock()
	if wasInVoice {
		runtime.EventsEmit(a.ctx, "voice_peer_left", id)
	}

	// Avisar a los demás que este usuario se fue (red en estrella)
	a.broadcastBye(id)
}

// SetVoicePresence notifies connected peers when this user joins or leaves voice.
func (a *App) SetVoicePresence(joined bool) {
	a.mu.Lock()
	room := a.voiceRoomCode
	typeName := "voice_leave"
	if joined {
		a.setVoiceSpaceLocked(a.currentChannelCodeLocked(), "")
		room = a.voiceRoomCode
		typeName = "voice_join"
	}
	packet := a.voiceAnnouncementLocked(typeName, room)
	if !joined {
		a.voiceRoomID, a.voiceRoomCode, a.voiceSpace = 0, "", ""
	}
	channels := a.voiceAnnouncementChannelsLocked(room)
	a.mu.Unlock()
	for _, ch := range channels {
		sendVoicePresence(ch, packet)
	}
}

func (a *App) SetVoiceAvailability(status string, muted, deafened bool) {
	a.mu.Lock()
	a.voiceAvailability = normalizeVoiceAvailability(status)
	a.voiceMuted, a.voiceDeafened = muted || deafened, deafened
	if a.voiceRoomID == 0 || a.voiceRoomID != a.currentChannelID {
		a.mu.Unlock()
		return
	}
	packet := a.voiceAnnouncementLocked("voice_join", a.voiceRoomCode)
	channels := a.voiceAnnouncementChannelsLocked(packet.Room)
	a.mu.Unlock()
	for _, ch := range channels {
		sendVoicePresence(ch, packet)
	}
}

func normalizeVoiceAvailability(status string) string {
	switch status {
	case "away", "busy", "invisible":
		return status
	default:
		return "available"
	}
}

func (a *App) voiceAnnouncementLocked(kind, room string) Packet {
	return Packet{
		Type: kind, Sender: a.username, Code: a.myCode, Room: room, Status: a.voiceAvailability,
		VoiceSpace: a.voiceSpace,
		Muted:      a.voiceMuted, Deafened: a.voiceDeafened,
	}
}

func (a *App) voiceAnnouncementChannelsLocked(room string) []*webrtc.DataChannel {
	channels := make([]*webrtc.DataChannel, 0, len(a.peers))
	for id, s := range a.peers {
		if id == room || (a.isHost && room == a.myCode && a.voiceSpaceVisibleLocked(room, a.voiceSpace, id)) {
			channels = append(channels, s.dc)
		}
	}
	return channels
}

func (a *App) peerInVoiceLocked(code, room string) bool {
	member, ok := a.voicePeers[code]
	return ok && (member.Room == "" || member.Room == room)
}

func (a *App) sendVoiceRoster(remoteID string, ch *webrtc.DataChannel) {
	a.mu.Lock()
	var roster []Packet
	if a.voiceRoomID != 0 && a.voiceRoomID == a.currentChannelID &&
		(remoteID == a.voiceRoomCode || (a.isHost && a.voiceRoomCode == a.myCode && a.voiceSpaceVisibleLocked(a.myCode, a.voiceSpace, remoteID))) {
		roster = append(roster, a.voiceAnnouncementLocked("voice_join", a.voiceRoomCode))
	}
	if a.isHost {
		for code, member := range a.voicePeers {
			if a.peerInVoiceLocked(code, a.myCode) && a.voiceSpaceVisibleLocked(a.myCode, member.VoiceSpace, remoteID) {
				roster = append(roster, member)
			}
		}
	}
	a.mu.Unlock()
	for _, packet := range roster {
		sendVoicePresence(ch, packet)
	}
}

func sendVoicePresence(ch *webrtc.DataChannel, packet Packet) {
	if ch == nil || ch.ReadyState() != webrtc.DataChannelStateOpen {
		return
	}
	if data, err := json.Marshal(packet); err == nil {
		_ = ch.SendText(string(data))
	}
}

func (a *App) discardPendingPeer(id string, pc *webrtc.PeerConnection) {
	a.mu.Lock()
	delete(a.connectingPeers, id)
	if session, exists := a.peers[id]; exists && session.pc == pc {
		delete(a.peers, id)
	}
	a.mu.Unlock()
	_ = pc.Close()
}

func (a *App) expirePendingPeer(id string, pc *webrtc.PeerConnection) {
	a.mu.Lock()
	session, exists := a.peers[id]
	if !exists || session.pc != pc || (session.dc != nil && session.dc.ReadyState() == webrtc.DataChannelStateOpen) {
		a.mu.Unlock()
		return
	}
	delete(a.peers, id)
	delete(a.connectingPeers, id)
	delete(a.voicePeers, id)
	delete(a.onlineSet, id)
	if len(a.peers) == 0 {
		a.onlineSet = make(map[string]bool)
	}
	a.mu.Unlock()

	_ = pc.Close()
	runtime.EventsEmit(a.ctx, "peer_disconnected", id)
}

func (a *App) ConnectToPeer(input string) string {
	return a.connectToChannel(input, "")
}

func (a *App) ConnectToPeerWithInvitation(input, invitation string) string {
	return a.connectToChannel(input, strings.TrimSpace(invitation))
}

func (a *App) connectToChannel(input, invitation string) string {
	raw := strings.TrimSpace(input)
	target := raw

	if strings.Contains(target, "Código: ") {
		parts := strings.Split(target, "Código: ")
		if len(parts) > 1 {
			target = strings.TrimSpace(parts[1])
		}
	} else if len(target) > 6 && strings.Contains(target, "/p2p/") {
		parts := strings.Split(target, "/p2p/")
		if len(parts) > 1 {
			id := parts[len(parts)-1]
			if len(id) >= 6 {
				target = id[len(id)-6:]
			}
		}
	}

	target = strings.ToUpper(strings.TrimSpace(target))
	if len(target) != 6 {
		return fmt.Sprintf("Código inválido (%s). Debe tener 6 caracteres.", target)
	}

	a.mu.Lock()
	myCode := a.myCode
	a.mu.Unlock()

	if myCode == "" {
		return "Debes iniciar el servidor primero para activar tu ID fijo."
	}

	if target == myCode {
		return "No puedes conectarte a tu propio código."
	}

	a.mu.Lock()
	if a.connectingPeers[target] {
		a.mu.Unlock()
		return fmt.Sprintf("La conexión con %s ya está en curso.", target)
	}
	if existing, exists := a.peers[target]; exists {
		state := webrtc.PeerConnectionStateClosed
		if existing != nil && existing.pc != nil {
			state = existing.pc.ConnectionState()
		}
		if state == webrtc.PeerConnectionStateNew || state == webrtc.PeerConnectionStateConnecting ||
			state == webrtc.PeerConnectionStateConnected || state == webrtc.PeerConnectionStateDisconnected {
			a.mu.Unlock()
			if state == webrtc.PeerConnectionStateConnected {
				return fmt.Sprintf("Ya estás conectado a %s.", target)
			}
			return fmt.Sprintf("La conexión con %s ya está en curso.", target)
		}
		delete(a.peers, target)
		delete(a.voicePeers, target)
	}
	if a.db != nil {
		if _, err := a.db.Exec(`DELETE FROM canales_abandonados WHERE codigo = ?`, target); err != nil {
			a.mu.Unlock()
			return "Error al recuperar el canal."
		}
	}
	a.connectingPeers[target] = true
	a.isHost = false
	a.currentChannelID = a.upsertCanal(target, "Chat P2P", "Texto & Voz en Vivo", "🐙")
	a.mu.Unlock()

	pc, err := newPeerConnection()
	if err != nil {
		a.mu.Lock()
		delete(a.connectingPeers, target)
		a.mu.Unlock()
		return fmt.Sprintf("Error creando WebRTC: %s", err.Error())
	}

	session := &PeerSession{
		id:          target,
		channelCode: target,
		pc:          pc,
	}

	dc, err := pc.CreateDataChannel("chat", nil)
	if err != nil {
		a.mu.Lock()
		delete(a.connectingPeers, target)
		a.mu.Unlock()
		_ = pc.Close()
		return fmt.Sprintf("Error creando canal de datos: %s", err.Error())
	}
	session.dc = dc

	// Canal de audio: no fiable y sin orden (maxRetransmits=0).
	// Para voz en vivo es mejor perder un paquete que esperar su retransmisión.
	maxRetransmits := uint16(0)
	unordered := false
	dca, err := pc.CreateDataChannel("audio", &webrtc.DataChannelInit{
		MaxRetransmits: &maxRetransmits,
		Ordered:        &unordered,
	})
	if err != nil {
		a.mu.Lock()
		delete(a.connectingPeers, target)
		a.mu.Unlock()
		_ = pc.Close()
		return fmt.Sprintf("Error creando canal de audio: %s", err.Error())
	}
	session.dca = dca

	dcv, err := pc.CreateDataChannel("video", &webrtc.DataChannelInit{
		MaxRetransmits: &maxRetransmits,
		Ordered:        &unordered,
	})
	if err != nil {
		a.mu.Lock()
		delete(a.connectingPeers, target)
		a.mu.Unlock()
		_ = pc.Close()
		return fmt.Sprintf("Error creando canal de video: %s", err.Error())
	}
	session.dcv = dcv

	a.mu.Lock()
	if old, exists := a.peers[target]; exists {
		if old.pc != nil {
			_ = old.pc.Close()
		}
	}
	a.peers[target] = session
	delete(a.connectingPeers, target)
	a.mu.Unlock()

	a.setupDataChannel(target, dc)
	a.setupDataChannel(target, dca)
	a.setupDataChannel(target, dcv)

	pc.OnICEConnectionStateChange(func(state webrtc.ICEConnectionState) {
		if state == webrtc.ICEConnectionStateDisconnected || state == webrtc.ICEConnectionStateFailed || state == webrtc.ICEConnectionStateClosed {
			a.removePeer(target)
			runtime.EventsEmit(a.ctx, "peer_disconnected", target)
		}
	})

	gatherComplete := webrtc.GatheringCompletePromise(pc)

	offer, err := pc.CreateOffer(nil)
	if err != nil {
		a.discardPendingPeer(target, pc)
		return fmt.Sprintf("Error creando oferta: %s", err.Error())
	}

	if err := pc.SetLocalDescription(offer); err != nil {
		a.discardPendingPeer(target, pc)
		return fmt.Sprintf("Error configurando oferta: %s", err.Error())
	}

	select {
	case <-gatherComplete:
	case <-time.After(5 * time.Second):
	}

	localOffer := pc.LocalDescription()
	offerBytes, err := json.Marshal(localOffer)
	if err != nil {
		a.discardPendingPeer(target, pc)
		return "Error codificando oferta"
	}
	offerB64 := base64.StdEncoding.EncodeToString(offerBytes)
	if signed, err := a.signChannelOffer(target, offerB64, invitation); err == nil {
		offerB64 = signed
	} else if invitation != "" {
		a.discardPendingPeer(target, pc)
		return "No se pudo verificar la identidad local para la invitación."
	}

	if err := a.sendSignal(target, "offer", offerB64); err != nil {
		a.discardPendingPeer(target, pc)
		return fmt.Sprintf("Error enviando solicitud a Vercel: %s", err.Error())
	}

	// Si la otra parte no responde, liberar el intento para habilitar Play y permitir reintentar.
	time.AfterFunc(30*time.Second, func() {
		a.expirePendingPeer(target, pc)
	})

	return fmt.Sprintf("Solicitud enviada a %s. Conectando P2P...", target)
}
