import { useEffect, useRef } from 'react';
import { Button } from '../atoms';
import { VoiceStatus } from '../molecules';
import { useVoiceNotifications } from '../../hooks/useVoiceNotifications';
import { VoiceCallControls, VoicePresenceDot } from './VoiceDock';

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

function Participant({ name, avatar, status, children }) {
  return (
    <div className="voice-stage__participant">
      <div className="voice-stage__portrait">
        {children || (avatar ? (
          <img className="voice-stage__avatar" src={avatar} alt="" />
        ) : (
          <span className="voice-stage__avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
        ))}
        <VoicePresenceDot status={status} />
      </div>
      <span className="voice-stage__participant-name" title={name}>{name}</span>
    </div>
  );
}

export function VoicePanel({ call, profile, participants, presence, video, screen }) {
  useVoiceNotifications();
  const { active, muted, remoteSpeaking, join } = call;
  const sharedScreens = Object.entries(video.remote).filter(([, source]) => source.kind === 'screen');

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
          <strong className="voice-info__title" id="general-voice-heading">Sala general · Voz</strong>
          <VoiceStatus active={active} muted={muted} remoteSpeaking={remoteSpeaking} />
        </div>
      </div>

      <div className="voice-stage">
        {active ? (
          <div className="voice-stage__participants" aria-label="Participantes en la llamada">
            <Participant name={profile.username || 'Tú'} avatar={profile.avatar} status={presence}>
              {video.stream && (
                <div className="voice-media__tile">
                  <StreamPreview stream={video.stream} label="Tu cámara" />
                </div>
              )}
            </Participant>
            {participants.map((participant) => {
              const camera = video.remote[`${participant.code}|cam`] ?? video.remote[`${participant.name}|cam`];
              return (
                <Participant key={participant.code} name={participant.name} avatar={participant.avatar} status={participant.voiceStatus}>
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
            <Button variant="success" className="voice-btn-join" onClick={join}>
              🎙️ Unirse a Voz
            </Button>
          ) : (
            <div className="voice-stage__controls" role="toolbar" aria-label="Controles de la sala general">
              <VoiceCallControls call={call} video={video} screen={screen} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
