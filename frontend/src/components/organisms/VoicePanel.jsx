import { useEffect, useRef } from 'react';
import { Button } from '../atoms';
import { VoiceStatus } from '../molecules';
import { useVoiceNotifications } from '../../hooks/useVoiceNotifications';
import { VoiceCallControls, VoicePresenceDot, microphoneIcon, headphonesIcon, audioOffStroke } from './VoiceDock';

function StreamPreview({ stream, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const preview = ref.current;
    preview.srcObject = stream;
    return () => {
      preview.pause();
      preview.srcObject = null;
    };
  }, [stream]);
  return <video ref={ref} autoPlay muted playsInline aria-label={label} />;
}

function Participant({ name, avatar, status, speaking, muted, deafened, children }) {
  const audioRestricted = muted || deafened;
  const audioLabel = deafened ? 'Silenciado · Ensordecido' : 'Silenciado';
  return (
    <div className="voice-stage__participant">
      <div className="voice-stage__portrait" data-speaking={speaking && !audioRestricted} data-audio-off={audioRestricted}>
        {children || (avatar ? (
          <img className="voice-stage__avatar" src={avatar} alt="" />
        ) : (
          <span className="voice-stage__avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
        ))}
        <VoicePresenceDot status={status} />
      </div>
      {audioRestricted && (
        <span className="voice-stage__audio-badge" role="img" aria-label={audioLabel} title={audioLabel}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={microphoneIcon + audioOffStroke} /></svg>
          {deafened && <svg viewBox="0 0 24 24" aria-hidden="true"><path d={headphonesIcon + audioOffStroke} /></svg>}
        </span>
      )}
      <span className="voice-stage__participant-name" title={name} aria-label={speaking && !audioRestricted ? `${name}, hablando` : undefined}>{name}</span>
    </div>
  );
}

export function VoicePanel({ call, room, profile, participants, presence, video, screen }) {
  useVoiceNotifications();
  const { active, muted, remoteSpeaking, join } = call;
  const sharedScreens = Object.entries(video.remote).filter(([key, source]) => source.kind === 'screen' &&
    participants.some((participant) => key === `${participant.code}|screen` || key === `${participant.name}|screen`));

  const classes = [
    'voice-panel',
    active && 'voice-panel--active',
    remoteSpeaking && 'voice-panel--speaking',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section className={classes} id="general-voice" tabIndex={-1} aria-labelledby="general-voice-heading">
      <div className="voice-header">
        <div className="voice-info">
          <strong className="voice-info__title" id="general-voice-heading">{room.name} · {room.count}/{room.limit} usuarios</strong>
          <VoiceStatus active={active} muted={muted} deafened={call.deafened} remoteSpeaking={remoteSpeaking} />
        </div>
      </div>

      <div className="voice-stage">
        {active ? (
          <div className="voice-stage__participants" aria-label="Participantes en la llamada">
            <Participant name={profile.username || 'Tú'} avatar={profile.avatar} status={presence} speaking={call.speaking} muted={muted} deafened={call.deafened}>
              {video.stream && (
                <div className="voice-media__tile">
                  <StreamPreview stream={video.stream} label="Tu cámara" />
                </div>
              )}
            </Participant>
            {participants.map((participant) => {
              const camera = video.remote[`${participant.code}|cam`] ?? video.remote[`${participant.name}|cam`];
              return (
                <Participant key={participant.code} name={participant.name} avatar={participant.avatar} status={participant.voiceStatus} speaking={call.remoteSpeakers.has(participant.code)} muted={participant.voiceMuted} deafened={participant.voiceDeafened}>
                  {camera && (
                    <div className="voice-media__tile">
                      <img src={camera.src} alt={`Cámara de ${participant.name}`} />
                    </div>
                  )}
                </Participant>
              );
            })}
          </div>
        ) : (
          <p>Únete para hablar en el canal.</p>
        )}
        {active && (screen.stream || sharedScreens.length > 0) && (
          <div className="voice-media">
            {screen.stream && (
              <figure className="voice-media__tile voice-media__tile--screen">
                <StreamPreview stream={screen.stream} label="Tu pantalla" />
                <figcaption>Tu pantalla</figcaption>
              </figure>
            )}
            {sharedScreens.map(([key, source]) => (
              <figure key={key} className="voice-media__tile voice-media__tile--screen">
                <img src={source.src} alt="" />
                <figcaption>Pantalla de {source.name}</figcaption>
              </figure>
            ))}
          </div>
        )}
        {active && video.on && video.devices.length > 1 && (
          <select className="select" aria-label="Cámara" value={video.selectedId} onChange={(event) => video.changeDevice(event.target.value)}>
            {video.devices.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>{device.label || `Cámara ${index + 1}`}</option>
            ))}
          </select>
        )}
        <div className="voice-actions">
          {!active ? (
            <Button variant="success" className="voice-btn-join" onClick={join} disabled={call.joining || room.count >= room.limit}>
              {call.joining ? 'Conectando…' : room.count >= room.limit ? 'Sala llena' : '🎙️ Unirse a Voz'}
            </Button>
          ) : (
            <div className="voice-stage__controls" role="group" aria-label={`Controles de ${room.name}`}>
              <VoiceCallControls call={call} video={video} screen={screen} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
