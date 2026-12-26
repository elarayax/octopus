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
	id          string
	channelCode string // canal al que pertenece esta conexión; no cambia al navegar
	channelID   int
	pc          *webrtc.PeerConnection
	dc          *webrtc.DataChannel // texto: fiable y ordenado
	dca         *webrtc.DataChannel // audio: no fiable, sin orden (baja latencia)
	dcv         *webrtc.DataChannel // video: no fiable, sin orden (frames JPEG)
	historyMu   sync.Mutex
	historyPart historyAssembly
}

// Evita consultar SQLite por cada fragmento de audio o cuadro de video.
func (a *App) sessionsForActiveChannel() (string, []*PeerSession) {
	a.mu.Lock()
	defer a.mu.Unlock()
	var code string
	var sessions []*PeerSession
	for _, session := range a.peers {
		if session != nil && session.channelID != 0 && session.channelID == a.currentChannelID {
			code = session.channelCode
			sessions = append(sessions, session)
		}
	}
	return code, sessions
}

func (a *App) sessionsForChannel(code string) []*PeerSession {
	if code == "" {
		return nil
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	var sessions []*PeerSession
	for _, session := range a.peers {
		if session != nil && session.channelCode == code {
			sessions = append(sessions, session)
		}
	}
	return sessions
}

// channelForPacket resuelve el destino a partir de la conexión que lo recibió.
func (a *App) channelForPacket(session *PeerSession, pkt Packet) int {
	if session == nil || session.channelCode == "" || (pkt.Room != "" && pkt.Room != session.channelCode) {
		return 0
	}
	a.mu.Lock()
	current := a.peers[session.id] == session
	a.mu.Unlock()
	if !current {
		return 0
	}
	return session.channelID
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
	return webrtc.Configuration{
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
}

func (a *App) StartServer(port string) string {
	a.mu.Lock()
	if a.stopPoll != nil {
		close(a.stopPoll)
	}
	a.stopPoll = make(chan struct{})
	stopChan := a.stopPoll
	a.myPort = port
	a.isHost = true
	a.myCode = getOrCreateFixedCode()
	code := a.myCode
	a.currentChannelID = a.upsertCanal(code, "Chat P2P", "Texto & Voz en Vivo", "🐙")
	a.mu.Unlock()

	info := a.GetChannelInfo()
	a.SetChannelInfo(info.Nombre, info.Subtitulo, info.Icono)
	runtime.EventsEmit(a.ctx, "channel_switched", code)

	go a.pollMailbox(stopChan)

	return fmt.Sprintf("Servidor activo con ID Fijo: %s", code)
}

func (a *App) pollMailbox(stopChan <-chan struct{}) {
	ticker := time.NewTicker(1500 * time.Millisecond)
	defer ticker.Stop()

	for {
		select {
		case <-stopChan:
			return
		case <-ticker.C:
			a.mu.Lock()
			code := a.myCode
			a.mu.Unlock()

			if code == "" {
				continue
			}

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
				if m.Type == "offer" {
					go a.handleIncomingOffer(m.From, m.SDP)
				} else if m.Type == "answer" {
					go a.handleIncomingAnswer(m.From, m.SDP)
				}
			}
		}
	}
}

func (a *App) setupDataChannel(session *PeerSession, dc *webrtc.DataChannel) {
	remoteID := session.id
	channelCode := session.channelCode
	isChat := dc.Label() == "chat"

	dc.OnOpen(func() {
		if isChat {
			runtime.EventsEmit(a.ctx, "peer_connected", remoteID)
			// Handshake: presentarse (nombre) y compartir el avatar propio
			a.sendHello(dc)
			a.sendAvatarTo(dc)
			// Presentarle también los demás usuarios conocidos (topología
			// estrella: los clientes no se hablan directo entre ellos)
			a.sendKnownPeersTo(dc)
			// Decirle si estoy en la llamada de voz
			a.sendCallStateTo(dc)
			// Sincronizar historiales: ambos lados piden y responden
			a.mu.Lock()
			myCode := a.myCode
			a.mu.Unlock()
			if raw, err := json.Marshal(Packet{Type: "history_req", Code: myCode, Room: channelCode, HistoryPaging: true}); err == nil {
				_ = dc.SendText(string(raw))
			}
			// El host comparte la identidad del canal
			a.mu.Lock()
			isHost := channelCode != "" && channelCode == a.myCode
			a.mu.Unlock()
			if isHost {
				a.sendChannelInfoTo(dc, channelCode)
			}
		}
	})

	dc.OnMessage(func(msg webrtc.DataChannelMessage) {
		var pkt Packet
		if err := json.Unmarshal(msg.Data, &pkt); err != nil {
			return
		}
		// Los clientes anteriores no envían room. En ese caso se usa el canal
		// de la conexión, nunca el canal seleccionado en la interfaz.
		channelID := a.channelForPacket(session, pkt)
		if channelID == 0 {
			return
		}
		a.handlePacket(session, channelID, pkt)
		// Estas solicitudes y respuestas pertenecen a la conexión directa.
		if pkt.Type == "history_req" || pkt.Type == "history" || pkt.Type == "channel" {
			return
		}

		// Retransmitir a los demás peers por el canal adecuado (topología
		// estrella). Copiamos la lista bajo el lock y enviamos FUERA de él:
		// SendText puede tardar y, con el lock tomado, bloquearía SendAudio,
		// SendVideo y todo lo demás (la voz se acumularía detrás del video).
		a.mu.Lock()
		targets := make([]*PeerSession, 0, len(a.peers))
		for id, target := range a.peers {
			if id == remoteID || target == nil || target.channelCode != channelCode {
				continue
			}
			targets = append(targets, target)
		}
		a.mu.Unlock()

		data := string(msg.Data)
		for _, session := range targets {
			ch := session.dc
			switch pkt.Type {
			case "audio":
				if session.dca != nil && session.dca.ReadyState() == webrtc.DataChannelStateOpen {
					ch = session.dca
				}
			case "video":
				// El video solo viaja por su canal; nunca cae al chat (lo saturaría)
				ch = nil
				if session.dcv != nil && session.dcv.ReadyState() == webrtc.DataChannelStateOpen {
					ch = session.dcv
				}
			}
			if ch == nil || ch.ReadyState() != webrtc.DataChannelStateOpen {
				continue
			}
			// Mismo criterio que en el envío local: si el canal va atrasado,
			// descartar. El host retransmite a varios peers y es justo donde
			// más se acumula el retraso si no se filtra.
			switch pkt.Type {
			case "audio":
				if ch.BufferedAmount() > maxAudioBuffered {
					continue
				}
			case "video":
				if ch.BufferedAmount() > maxVideoBuffered {
					continue
				}
			}
			_ = ch.SendText(data)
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
	inCall := make(map[string]bool, len(a.callSet))
	for k, v := range a.callSet {
		inCall[k] = v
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
		// Quién de ellos está en la llamada (para pintar su tile con avatar)
		if inCall[m.Codigo] {
			cp := Packet{Type: "call", Sender: m.Nombre, Code: m.Codigo, Online: true}
			if raw, err := json.Marshal(cp); err == nil {
				_ = dc.SendText(string(raw))
			}
		}
	}
}

// sendChannelInfoTo comparte la identidad del canal de esta conexión.
func (a *App) sendChannelInfoTo(dc *webrtc.DataChannel, channelCode string) {
	id := a.canalIDByCodigo(channelCode)
	if id == 0 {
		return
	}
	info := a.channelInfoByID(id)
	raw, err := json.Marshal(info)
	if err != nil {
		return
	}
	pkt, err := json.Marshal(Packet{Type: "channel", Code: channelCode, Room: channelCode, Channel: string(raw)})
	if err != nil {
		return
	}

	_ = dc.SendText(string(pkt))
}

func (a *App) broadcastChannelInfo(info ChannelInfo, channelCode string) {
	raw, err := json.Marshal(info)
	if err != nil {
		return
	}
	pkt, err := json.Marshal(Packet{Type: "channel", Code: channelCode, Room: channelCode, Channel: string(raw)})
	if err != nil {
		return
	}
	for _, s := range a.sessionsForChannel(channelCode) {
		if s.dc != nil && s.dc.ReadyState() == webrtc.DataChannelStateOpen {
			_ = s.dc.SendText(string(pkt))
		}
	}
}

// broadcastBye avisa a los demás peers que un usuario se fue
func (a *App) broadcastBye(code, channelCode string) {
	raw, err := json.Marshal(Packet{Type: "bye", Code: code, Room: channelCode})
	if err != nil {
		return
	}
	for _, s := range a.sessionsForChannel(channelCode) {
		if s.dc != nil && s.dc.ReadyState() == webrtc.DataChannelStateOpen {
			_ = s.dc.SendText(string(raw))
		}
	}
}

// handlePacket procesa los paquetes de control y chat recibidos
func (a *App) handlePacket(session *PeerSession, channelID int, pkt Packet) {
	remoteID := session.id
	channelCode := session.channelCode
	// Identificar al emisor: su código fijo o, si falta, el del canal directo
	code := pkt.Code
	if code == "" {
		code = remoteID
	}

	switch pkt.Type {
	case "audio":
		if !a.isActiveChannel(channelID) {
			break
		}
		// Se emite junto al código del hablante: cada voz necesita su propio
		// búfer de reproducción en el frontend (ver useAudioPlayback).
		runtime.EventsEmit(a.ctx, "receive_audio", code, pkt.Audio)

	case "video":
		if a.isActiveChannel(channelID) {
			runtime.EventsEmit(a.ctx, "receive_video", pkt.Sender, pkt.Video, pkt.Kind)
		}
	case "voice_join":
		if code != a.myCode {
			a.mu.Lock()
			_, alreadyJoined := a.voicePeers[code]
			a.voicePeers[code] = true
			a.mu.Unlock()
			if !alreadyJoined {
				runtime.EventsEmit(a.ctx, "voice_peer_joined", code)
			}
		}

	case "voice_leave":
		if code != a.myCode {
			a.mu.Lock()
			_, wasJoined := a.voicePeers[code]
			delete(a.voicePeers, code)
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

	case "call":
		if code == a.myCode {
			break
		}
		a.mu.Lock()
		if pkt.Online {
			a.callSet[code] = true
		} else {
			delete(a.callSet, code)
		}
		a.mu.Unlock()
		runtime.EventsEmit(a.ctx, "call_state", pkt.Sender, pkt.Online, pkt.Muted, pkt.Deafened)
	case "reaction":
		if a.messageUIDExists(channelID, pkt.MsgID) {
			a.applyReaction(pkt.MsgID, pkt.Sender, pkt.Emoji, pkt.Add, channelCode)
		}

	case "bye":
		a.mu.Lock()
		delete(a.onlineSet, code)
		delete(a.callSet, code)
		_, wasInVoice := a.voicePeers[code]
		delete(a.voicePeers, code)
		a.mu.Unlock()
		if wasInVoice {
			runtime.EventsEmit(a.ctx, "voice_peer_left", code)
		}
		runtime.EventsEmit(a.ctx, "peer_info", UserEntry{Name: "", Online: false})

	case "channel":
		// Actualizar el canal de la sesión sin cambiar la selección del usuario.
		var info ChannelInfo
		if err := json.Unmarshal([]byte(pkt.Channel), &info); err == nil && info.Nombre != "" && code == channelCode {
			a.updateCanalInfo(channelID, info.Nombre, info.Subtitulo, info.Icono)
			if _, active := a.activeChannel(); active == channelCode {
				a.setTitle(info.Nombre)
				runtime.EventsEmit(a.ctx, "channel_info", info)
			}
		}

	case "image":
		if msg, ok := a.storeIncomingMessage(channelID, channelCode, pkt, "image"); ok {
			runtime.EventsEmit(a.ctx, "receive_message", msg)
		}

	case "history_req":
		a.sendHistoryPage(session, channelID, pkt)

	case "history":
		a.receiveHistoryPage(session, channelID, pkt)

	default: // "text"
		if pkt.Code != "" && pkt.Code != a.myCode {
			a.mu.Lock()
			a.onlineSet[pkt.Code] = true
			a.mu.Unlock()
			a.upsertMiembro(pkt.Code, pkt.Sender, "")
		}
		if msg, ok := a.storeIncomingMessage(channelID, channelCode, pkt, "text"); ok {
			runtime.EventsEmit(a.ctx, "receive_message", msg)
		}
	}
}

func (a *App) storeIncomingMessage(channelID int, channelCode string, pkt Packet, kind string) (Message, bool) {
	if channelID == 0 || channelCode == "" || a.messageUIDExists(channelID, pkt.MsgID) {
		return Message{}, false
	}
	msg := Message{ChannelCode: channelCode, Sender: pkt.Sender, Kind: kind, ReplyTo: pkt.ReplyTo}
	body := pkt.Text
	if kind == "image" {
		body = pkt.Image
		msg.Image = "data:image/webp;base64," + body
	} else {
		msg.Text = body
	}
	var err error
	msg.ID, err = a.saveMessageFull(channelID, pkt.Sender, body, kind, "", pkt.MsgID, pkt.ReplyTo)
	if err != nil {
		fmt.Printf("Error guardando mensaje recibido: %v\n", err)
		return Message{}, false
	}
	return msg, true
}

func (a *App) handleIncomingOffer(fromPeerID, offerB64 string) {
	sdpBytes, err := base64.StdEncoding.DecodeString(offerB64)
	if err != nil {
		return
	}
	var offer webrtc.SessionDescription
	if err := json.Unmarshal(sdpBytes, &offer); err != nil {
		return
	}

	a.mu.Lock()
	channelCode := a.myCode
	a.mu.Unlock()
	if channelCode == "" {
		return
	}
	channelID := a.canalIDByCodigo(channelCode)
	if channelID == 0 {
		return
	}
	pc, err := newPeerConnection()
	if err != nil {
		return
	}

	session := &PeerSession{
		id:          fromPeerID,
		channelCode: channelCode,
		channelID:   channelID,
		pc:          pc,
	}

	a.mu.Lock()
	if old, exists := a.peers[fromPeerID]; exists {
		if old.pc != nil {
			_ = old.pc.Close()
		}
	}
	a.peers[fromPeerID] = session
	a.mu.Unlock()

	pc.OnDataChannel(func(dc *webrtc.DataChannel) {
		switch dc.Label() {
		case "audio":
			session.dca = dc
		case "video":
			session.dcv = dc
		default:
			session.dc = dc
		}
		a.setupDataChannel(session, dc)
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
	delete(a.connectingPeers, id)
	var remaining int
	_, wasInVoice := a.voicePeers[id]
	delete(a.voicePeers, id)
	var channelCode string
	if s, exists := a.peers[id]; exists {
		channelCode = s.channelCode
		if s.pc != nil {
			_ = s.pc.Close()
		}
		delete(a.peers, id)
	}
	remaining = len(a.peers)
	delete(a.onlineSet, id)
	delete(a.callSet, id)
	if remaining == 0 {
		// Sin peers directos ya no llegamos a nadie: nadie está activo.
		// El directorio (nombres y avatares) se conserva en SQLite.
		a.onlineSet = make(map[string]bool)
		a.callSet = make(map[string]bool)
	}
	a.mu.Unlock()
	if wasInVoice {
		runtime.EventsEmit(a.ctx, "voice_peer_left", id)
	}

	// Avisar a los demás que este usuario se fue (red en estrella)
	a.broadcastBye(id, channelCode)
}

// SetVoicePresence notifies connected peers when this user joins or leaves voice.
func (a *App) SetVoicePresence(joined bool) {
	_, channelCode := a.activeChannel()
	a.mu.Lock()
	username, code := a.username, a.myCode
	a.mu.Unlock()
	sessions := a.sessionsForChannel(channelCode)

	typeName := "voice_leave"
	if joined {
		typeName = "voice_join"
	}
	data, err := json.Marshal(Packet{Type: typeName, Room: channelCode, Sender: username, Code: code})
	if err != nil {
		return
	}
	for _, s := range sessions {
		ch := s.dca
		if ch == nil || ch.ReadyState() != webrtc.DataChannelStateOpen {
			ch = s.dc
		}
		if ch != nil && ch.ReadyState() == webrtc.DataChannelStateOpen {
			_ = ch.SendText(string(data))
		}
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
		return "Debes iniciar el servidor antes de conectarte a un canal. Abre «Menú» → «Iniciar servidor…», pulsa «Iniciar con esta identidad» y vuelve a pulsar Play."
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
	a.upsertCanal(target, "Chat P2P", "Texto & Voz en Vivo", "🐙")
	channelID := a.canalIDByCodigo(target)
	if channelID == 0 {
		a.mu.Unlock()
		return "Error: no se pudo crear el canal"
	}
	a.connectingPeers[target] = true
	a.isHost = false
	changedChannel := a.currentChannelID != channelID
	a.currentChannelID = channelID
	a.mu.Unlock()
	if changedChannel {
		info := a.channelInfoByID(channelID)
		a.setTitle(info.Nombre)
		runtime.EventsEmit(a.ctx, "channel_info", info)
		runtime.EventsEmit(a.ctx, "channel_switched", target)
	}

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
		channelID:   channelID,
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

	// Canal de video: igual que el de audio (mejor perder un frame que esperarlo)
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

	a.setupDataChannel(session, dc)
	a.setupDataChannel(session, dca)
	a.setupDataChannel(session, dcv)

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
