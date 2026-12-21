import { useEffect, useRef } from 'react';
import { Button } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';
import { VoiceStatus } from '../molecules';
import { useVoiceNotifications } from '../../hooks/useVoiceNotifications';
import { VoiceFriendMenu } from './VoiceFriendMenu';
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

function Participant({ name, avatar, status, speaking, muted, deafened, code, onFriendRequest, mediaKind, children }) {
  const audioRestricted = muted || deafened;
  const audioLabel = deafened ? 'Silenciado · Ensordecido' : 'Silenciado';
  const audioBadge = audioRestricted && (
    <span className="voice-stage__audio-badge" role="img" aria-label={audioLabel} title={audioLabel}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={microphoneIcon + audioOffStroke} /></svg>
      {deafened && <svg viewBox="0 0 24 24" aria-hidden="true"><path d={headphonesIcon + audioOffStroke} /></svg>}
    </span>
  );
  const nameLabel = <span className="voice-stage__participant-name" title={name}>{name}</span>;
  return (
    <div className="voice-stage__participant" data-video={Boolean(children)} data-media-kind={mediaKind}>
      <div className="voice-stage__portrait" data-speaking={Boolean(speaking && !audioRestricted)}>
        {children || (avatar ? (
          <img className="voice-stage__avatar" src={avatar} alt="" />
        ) : (
          <span className="voice-stage__avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
        ))}
        {status && <VoicePresenceDot status={status} />}
        {children && audioBadge}
      </div>
      {nameLabel}
      {!children && audioBadge}
      <VoiceFriendMenu code={code} name={name} onRequest={onFriendRequest} contextTarget=".voice-stage__participant" />
    </div>
  );
}

export function VoicePanel({ call, room, profile, participants, presence, video, screen, onFriendRequest }) {
  useVoiceNotifications();
  const { active, muted } = call;
  const localName = profile.username || 'Tú';
  const attendees = participants.map((participant) => {
    const source = (kind) => video.remote[`${participant.code}|${kind}`] ?? video.remote[`${participant.name}|${kind}`];
    const camera = source('cam');
    const screenShare = source('screen');
    return {
      id: participant.code,
      name: participant.name,
      code: participant.simulated ? undefined : participant.code,
      onFriendRequest,
      avatar: participant.avatar,
      status: participant.voiceStatus,
      speaking: call.remoteSpeakers.has(participant.code),
      muted: participant.voiceMuted || participant.adminMuted,
      deafened: participant.voiceDeafened || participant.adminDeafened,
      camera: camera && <img src={camera.src} alt={`Cámara de ${participant.name}`} />,
      screenShare: screenShare && <img src={screenShare.src} alt={`Pantalla de ${participant.name}`} />,
    };
  });
  if (active) attendees.unshift({
    id: 'self',
    name: localName,
    avatar: profile.avatar,
    status: presence,
    speaking: call.speaking,
    muted: muted || call.moderation?.muted,
    deafened: call.deafened || call.moderation?.deafened,
    camera: video.stream && <StreamPreview stream={video.stream} label="Tu cámara" />,
    screenShare: screen.stream && <StreamPreview stream={screen.stream} label="Tu pantalla" />,
  });
  return <VoiceStage call={call} room={room} attendees={attendees} video={video} screen={screen} />;
}

export function VoiceStage({ call, room, attendees, video, screen, feedback, children }) {
  const { active, remoteSpeaking, join } = call;
  const avatars = attendees.filter(({ camera, screenShare }) => !camera && !screenShare);
  const streams = attendees.flatMap(({ id, camera, screenShare, ...participant }) => [
    ...(camera ? [{ id: `${id}-camera`, participant, media: camera }] : []),
    ...(screenShare ? [{
      id: `${id}-screen`,
      participant: { ...(camera ? {} : participant), name: `Pantalla de ${participant.name}` },
      media: screenShare,
      kind: 'screen',
    }] : []),
  ]);
  const hasStreams = streams.length > 0;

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
          <span className="voice-info__icon" aria-hidden="true">{room.icon || '♪'}</span>
          <strong className="voice-info__title" id="general-voice-heading">{room.name}</strong>
          <VoiceStatus count={room.count} limit={room.limit} />
        </div>
      </div>

      <div className="voice-stage">
        <div className="voice-stage__content" data-has-media={hasStreams} data-split-media={hasStreams && avatars.length > 0}>
          {avatars.length > 0 && (
            <div className="voice-stage__participants" role="group" aria-label="Participantes sin video">
              {avatars.map(({ id, camera, screenShare, ...participant }) => <Participant key={id} {...participant} />)}
            </div>
          )}
          {hasStreams && (
            <div className="voice-media" role="group" aria-label="Transmisiones">
              {streams.map(({ id, participant, media, kind }) => (
                <Participant key={id} {...participant} mediaKind={kind}><div className="voice-media__tile">{media}</div></Participant>
              ))}
            </div>
          )}
          {!attendees.length && !feedback && <p>Únete para hablar en el canal.</p>}
        </div>
        {feedback}
        {children}
        <div className="voice-actions">
          {!active ? (
            <Button variant="success" className="voice-btn-join" onClick={join} disabled={call.joining || room.count >= room.limit}>
              {call.joinLabel ?? (call.joining ? 'Conectando…' : room.count >= room.limit ? 'Sala llena' : '🎙️ Unirse a Voz')}
            </Button>
          ) : (
            <div className="voice-stage__controls" role="group" aria-label={`Controles de ${room.name}`}>
              <VoiceCallControls call={call} video={video} screen={screen} highlightAudioOff cameraOptions={
                <AnchoredPopover label="Elegir cámara" trigger="⋯" triggerClassName="voice-camera__options" className="voice-camera__menu settings-choice-list">
                  {(close) => (
                    <>
                      <strong>Cámara</strong>
                      {video.devices.length === 0 && <p>No hay cámaras disponibles.</p>}
                      {video.devices.map((device, index) => (
                        <Button key={device.deviceId} size="sm" variant="ghost" aria-pressed={device.deviceId === video.selectedId} onClick={() => {
                          if (device.deviceId !== video.selectedId) video.changeDevice(device.deviceId);
                          close();
                        }}>{device.label || `Cámara ${index + 1}`}</Button>
                      ))}
                    </>
                  )}
                </AnchoredPopover>
              } />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
