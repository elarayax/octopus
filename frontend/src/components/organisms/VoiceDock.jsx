import { useId, useState } from 'react';
import { Button, Label, Select } from '../atoms';
import { DeviceSelect, LevelMeter, SliderRow } from '../molecules';

export const microphoneIcon = 'M9 8V5a3 3 0 0 1 6 0v6a3 3 0 0 1-4 2.8M5 10v1a7 7 0 0 0 14 0v-1M12 18v4';
export const headphonesIcon = 'M3 14v-2a9 9 0 0 1 18 0v2M3 14h4v6H5a2 2 0 0 1-2-2Zm18 0h-4v6h2a2 2 0 0 0 2-2Z';
export const audioOffStroke = 'M3 3l18 18';

const presenceLabels = {
  available: 'Disponible',
  away: 'Ausente',
  busy: 'Ocupado',
  invisible: 'Invisible',
};

export function VoicePresenceDot({ status }) {
  const label = presenceLabels[status];
  return <span className="voice-presence-dot" role="img" data-presence={status} aria-label={label} title={label} />;
}

function VoiceControl({ label, icon, onClick, pressed, ...props }) {
  return (
    <Button
      variant="secondary"
      size="sm"
      className="voice-dock__icon"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      {...props}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={icon} />
      </svg>
    </Button>
  );
}

function DisconnectButton({ onClick, disabled }) {
  return (
    <Button
      variant="danger"
      size="sm"
      className="voice-disconnect"
      aria-label="Desconectarse de voz"
      title="Desconectarse de voz"
      onClick={onClick}
      disabled={disabled}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M3 12a15 15 0 0 1 18 0v4h-4l-2-3a12 12 0 0 0-6 0l-2 3H3z" />
      </svg>
    </Button>
  );
}

export function VoiceCallControls({ call, video, screen, audioControl, cameraOptions, highlightAudioOff = false }) {
  const deafened = call.deafened || (highlightAudioOff && call.moderation?.deafened);
  const muted = call.muted || (highlightAudioOff && (call.moderation?.muted || call.moderation?.deafened));
  const cameraToggle = (
    <VoiceControl
      label={video.on || video.starting ? 'Apagar cámara' : 'Activar cámara'}
      icon={`M3 5h12v14H3zM15 10l6-4v12l-6-4${video.on ? '' : 'M3 3l18 18'}`}
      pressed={video.on || video.starting}
      onClick={video.toggle}
      disabled={video.disabled}
    />
  );
  return (
    <>
      <VoiceControl
        label={call.muted ? 'Activar micrófono' : 'Silenciar micrófono'}
        icon={microphoneIcon + (muted ? audioOffStroke : '')}
        data-audio-off={highlightAudioOff ? Boolean(muted) : undefined}
        pressed={call.muted}
        onClick={call.toggleMute}
        disabled={call.controlsDisabled || call.muteDisabled}
      />
      <VoiceControl
        label={call.deafened ? 'Reactivar audio del canal' : 'Ensordecer'}
        icon={headphonesIcon + (deafened ? audioOffStroke : '')}
        data-audio-off={highlightAudioOff ? Boolean(deafened) : undefined}
        pressed={call.deafened}
        onClick={call.toggleDeafen}
        disabled={call.controlsDisabled}
      />
      {!cameraOptions && cameraToggle}
      <VoiceControl
        label={screen.on || screen.starting ? 'Dejar de compartir pantalla' : 'Compartir pantalla'}
        icon="M3 4h18v13H3zM8 21h8m-4-4v4m-3-10 3-3 3 3m-3-3v6"
        pressed={screen.on || screen.starting}
        onClick={screen.toggle}
        disabled={screen.disabled}
      />
      {audioControl}
      {cameraOptions && <div className="voice-camera">{cameraToggle}{cameraOptions}</div>}
      <DisconnectButton onClick={call.leave} disabled={call.joining} />
    </>
  );
}

export function VoiceDock({ call, room, video, screen, presence, onPresenceChange, liveKitOpen, liveKitConnected, onCloseLiveKit }) {
  const [audioOpen, setAudioOpen] = useState(false);
  const audioSettingsId = useId();
  const audioControl = (
    <VoiceControl
      label="Configuración de micrófono y volúmenes"
      icon="M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M8 4v4m6 2v4m-8 2v4"
      aria-expanded={audioOpen}
      aria-controls={audioSettingsId}
      onClick={() => setAudioOpen((open) => !open)}
    />
  );

  return (
    <section className="voice-dock" aria-label="Controles de voz">
      <div id={audioSettingsId} className="voice-dock__settings" role="region" aria-label="Configuración de micrófono y volúmenes" hidden={!audioOpen}>
        <DeviceSelect
          devices={call.devices}
          value={call.selectedId}
          onChange={call.changeDevice}
          onRefresh={call.refreshDevices}
        />
        <div className="voice-device-selector">
          <Label htmlFor="voice-output">🔊 Salida:</Label>
          <Select id="voice-output" className="voice-select" value={call.outputId} onChange={(event) => call.setOutputId(event.target.value)}>
            <option value="">Predeterminada del sistema</option>
            {call.outputs.map(({ deviceId, label }, index) => <option key={deviceId} value={deviceId}>{label || `Salida ${index + 1}`}</option>)}
          </Select>
        </div>
        <LevelMeter ref={call.meterRef} />
        <SliderRow
          id="mic-gain"
          label="🎙️ Tu volumen"
          value={call.micGain}
          onChange={call.setMicGain}
          accent="var(--color-success-bright)"
        />
        <SliderRow
          id="playback-gain"
          label="🔊 Voz recibida"
          value={call.playbackGain}
          onChange={call.setPlaybackGain}
          accent="var(--color-info-soft)"
        />
      </div>
      <div className="voice-dock__connection" data-active={call.active || liveKitConnected}>
        <strong>{call.active || liveKitConnected ? 'Voz conectada' : liveKitOpen ? 'Conectando a voz' : 'Voz desconectada'}</strong>
        <span>{call.active || liveKitOpen ? room.name : 'Únete a un canal'}</span>
      </div>
      <div className="voice-dock__presence">
        <VoicePresenceDot status={presence} />
        <select aria-label="Estado de disponibilidad" value={presence} onChange={(event) => onPresenceChange(event.target.value)}>
          {Object.entries(presenceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div className="voice-dock__controls" data-active={call.active}>
        {liveKitOpen ? (
          <>{audioControl}<DisconnectButton onClick={onCloseLiveKit} /></>
        ) : call.active ? (
          <VoiceCallControls call={call} video={video} screen={screen} audioControl={audioControl} />
        ) : (
          <>
            {audioControl}
            <Button variant="success" size="sm" className="voice-dock__action" disabled={call.joining || room.count >= room.limit} onClick={call.join}>
              Unirse
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
