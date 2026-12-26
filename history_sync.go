package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"

	"github.com/pion/webrtc/v4"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// Un mensaje individual antiguo puede superar el presupuesto de una página.
// Sus fragmentos viajan por el canal de chat ordenado y fiable.
const historyFragmentSize = 512 * 1024

type historyAssembly struct {
	data   bytes.Buffer
	before int64
	next   int64
	parts  int
	index  int
}

func sendHistoryPacket(session *PeerSession, pkt Packet) error {
	if session == nil || session.dc == nil || session.dc.ReadyState() != webrtc.DataChannelStateOpen {
		return fmt.Errorf("canal de chat no disponible")
	}
	raw, err := json.Marshal(pkt)
	if err != nil {
		return err
	}
	return session.dc.SendText(string(raw))
}

func (a *App) sendHistoryPage(session *PeerSession, channelID int, request Packet) {
	if request.HistoryAfter < 0 {
		return
	}
	var history string
	var next int64
	var err error
	if request.HistoryPaging {
		history, next, err = a.exportHistoryPage(channelID, request.HistoryAfter)
	} else {
		history, _, err = a.exportHistoryRange(channelID, 0, true)
	}
	if err != nil {
		fmt.Printf("Error exportando historial: %v\n", err)
		return
	}
	pkt := Packet{Type: "history", Room: session.channelCode, History: history}
	if request.HistoryPaging {
		pkt.HistoryPaging = true
		pkt.HistoryAfter = request.HistoryAfter
		pkt.HistoryNext = next
		wire, err := json.Marshal(pkt)
		if err != nil {
			return
		}
		if len(wire) > historyBudget+4096 {
			parts := (len(history) + historyFragmentSize - 1) / historyFragmentSize
			pkt.HistoryParts = parts
			for i := 0; i < parts; i++ {
				start, end := i*historyFragmentSize, (i+1)*historyFragmentSize
				if end > len(history) {
					end = len(history)
				}
				pkt.HistoryPart = i
				pkt.History = base64.StdEncoding.EncodeToString([]byte(history[start:end]))
				if err := sendHistoryPacket(session, pkt); err != nil {
					fmt.Printf("Error enviando fragmento del historial: %v\n", err)
					return
				}
			}
			return
		}
	} else {
		// Los clientes anteriores no reconocen fragmentos ni cursores.
		raw, err := json.Marshal(pkt)
		if err != nil || len(raw) >= 4*1024*1024 {
			fmt.Printf("Historial demasiado grande para un cliente sin paginación\n")
			return
		}
	}
	if err := sendHistoryPacket(session, pkt); err != nil {
		fmt.Printf("Error enviando historial: %v\n", err)
	}
}

// assembleHistory devuelve el historial completo cuando llegan todos los
// fragmentos. Cada conexión conserva su propio estado.
func (session *PeerSession) assembleHistory(pkt Packet) (string, bool) {
	if pkt.HistoryParts == 0 {
		return pkt.History, true
	}
	session.historyMu.Lock()
	defer session.historyMu.Unlock()
	state := &session.historyPart
	if pkt.HistoryPart == 0 {
		*state = historyAssembly{before: pkt.HistoryAfter, next: pkt.HistoryNext, parts: pkt.HistoryParts}
	}
	if pkt.HistoryParts < 1 || pkt.HistoryPart != state.index ||
		pkt.HistoryParts != state.parts || pkt.HistoryAfter != state.before || pkt.HistoryNext != state.next {
		*state = historyAssembly{}
		return "", false
	}
	data, err := base64.StdEncoding.DecodeString(pkt.History)
	if err != nil {
		*state = historyAssembly{}
		return "", false
	}
	_, _ = state.data.Write(data)
	state.index++
	if state.index != state.parts {
		return "", false
	}
	history := state.data.String()
	*state = historyAssembly{}
	return history, true
}

func (a *App) receiveHistoryPage(session *PeerSession, channelID int, pkt Packet) {
	if pkt.HistoryPaging && (pkt.HistoryAfter < 0 || pkt.HistoryNext < 0 ||
		(pkt.HistoryNext != 0 && pkt.HistoryNext <= pkt.HistoryAfter)) {
		return
	}
	history, complete := session.assembleHistory(pkt)
	if !complete {
		return
	}
	// No avanzar el cursor si el JSON no se puede interpretar.
	if !json.Valid([]byte(history)) {
		return
	}
	added, err := a.mergeHistoryResult(channelID, history)
	if added > 0 {
		fmt.Printf("Historial sincronizado: %d mensajes nuevos\n", added)
		runtime.EventsEmit(a.ctx, "history_synced", added, session.channelCode)
	}
	if err != nil {
		fmt.Printf("Error guardando historial: %v\n", err)
		return
	}
	if pkt.HistoryPaging && pkt.HistoryNext > 0 {
		if err := sendHistoryPacket(session, Packet{
			Type: "history_req", Room: session.channelCode,
			HistoryPaging: true, HistoryAfter: pkt.HistoryNext,
		}); err != nil {
			fmt.Printf("Error solicitando la siguiente página: %v\n", err)
		}
	}
}
