export function VoiceStatus({ active, muted, deafened, remoteSpeaking }) {
  const audioStatus = deafened ? '🔇 Audio y micrófono silenciados' : muted ? '🔇 Micrófono silenciado' : '🎙️ Micrófono abierto';
  return (
    <div className={`voice-status ${active ? 'voice-status--active' : ''}`}>
      {active ? (
        <span>🟢 En llamada continua ({audioStatus})</span>
      ) : (
        <span>⚪ Fuera de llamada</span>
      )}
      {remoteSpeaking && <span className="voice-status__remote">🔊 Alguien está hablando...</span>}
    </div>
  );
}
