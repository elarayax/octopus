import { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track } from 'livekit-client';
import { Button } from '../atoms';
import { VoiceStage } from './VoicePanel';
import { createLiveKitMicProcessor } from './liveKitMicProcessor';
import { JoinVoiceSpace, RequestSharedVoiceAccess, SetVoicePresence } from '../../../wailsjs/go/main/App';


function MediaTrack({ track, local, deafened, volume }) {
  const element = useRef(null);
  useEffect(() => {
    const node = element.current;
    track.attach(node);
    return () => track.detach(node);
  }, [track]);
  useEffect(() => {
    if (track.kind === Track.Kind.Audio) track.setVolume?.(deafened ? 0 : volume);
  }, [track, volume, deafened]);

  return track.kind === Track.Kind.Audio
    ? <audio ref={element} autoPlay muted={deafened} />
    : <video ref={element} autoPlay playsInline muted={local} />;
}

const refreshEvents = [
  RoomEvent.ConnectionStateChanged, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
  RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
  RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.AudioPlaybackStatusChanged,
  RoomEvent.ActiveSpeakersChanged,
];

// Serialize presence changes across room switches and React effect cleanup.
let presenceQueue = Promise.resolve();
function updateVoicePresence(action) {
  const next = presenceQueue.then(action);
  presenceQueue = next.catch(() => {});
  return next;
}

async function setParticipantMicrophone(participant, enabled, processor, deviceId) {
  const publication = await participant.setMicrophoneEnabled(enabled,
    enabled && deviceId && deviceId !== 'default' ? { deviceId } : undefined);
  const track = publication?.audioTrack;
  if (enabled && track && track.getProcessor() !== processor) {
    try {
      await track.setProcessor(processor);
    } catch (error) {
      await participant.setMicrophoneEnabled(false);
      throw error;
    }
  }
}

export default function LiveKitBeta({ tokenEndpoint, roomName, channelCode, presenceChannel, personal, voiceRoom, profile, presence, audioPrefs, simulatedParticipants, presenceMembers, moderation, onClose, onOccupancy, onVoiceState, onFriendRequest }) {
  const [room, setRoom] = useState(null);
  const [, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deafened, setDeafened] = useState(false);
  const [devices, setDevices] = useState([]);
  const [camera, setCamera] = useState('');
  const restoreMicrophone = useRef(false);
  const [micProcessor] = useState(() => createLiveKitMicProcessor(audioPrefs.meterRef, audioPrefs.micGain));
  const { selectedId, outputId, micGain, playbackGain, refreshDevices: refreshAudioDevices } = audioPrefs;
  const selectedMic = useRef(selectedId);
  selectedMic.current = selectedId;

  useEffect(() => {
    micProcessor.setGain(micGain);
  }, [micGain, micProcessor]);

  useEffect(() => {
    if (!room) return;
    room.switchActiveDevice('audioinput', selectedId || 'default').catch(() => setError('No se pudo seleccionar el micrófono.'));
  }, [room, selectedId]);

  useEffect(() => {
    if (!room || (!outputId && !room.getActiveDevice('audiooutput'))) return;
    room.switchActiveDevice('audiooutput', outputId || 'default').catch(() => setError('No se pudo seleccionar la salida de audio.'));
  }, [room, outputId]);

  useEffect(() => {
    if (room && !busy) void refreshAudioDevices();
  }, [room, busy, refreshAudioDevices]);

  useEffect(() => {
    const media = navigator.mediaDevices;
    let mounted = true;
    const refreshDevices = () => {
      media?.enumerateDevices().then((list) => {
        if (mounted) setDevices(list);
      }).catch(() => {});
    };
    refreshDevices();
    media?.addEventListener('devicechange', refreshDevices);
    return () => {
      mounted = false;
      media?.removeEventListener('devicechange', refreshDevices);
    };
  }, [room, busy]);

  useEffect(() => {
    const session = new Room({
      adaptiveStream: true,
      dynacast: true,
      webAudioMix: true,
    });
    const controller = new AbortController();
    let presenceJoined = false;
    const releasePresence = () => updateVoicePresence(async () => {
      if (presenceJoined) {
        presenceJoined = false;
        await SetVoicePresence(false);
      }
    }).catch(() => {});
    const update = () => refresh((revision) => revision + 1);
    const disconnected = () => {
      void releasePresence();
      setRoom(null);
      setError('Se cerró la conexión de voz.');
    };
    refreshEvents.forEach((event) => session.on(event, update));
    session.on(RoomEvent.Disconnected, disconnected);

    const space = voiceRoom.id;
    const localRequest = import.meta.env.DEV && tokenEndpoint === '/__octopus/livekit-token';
    const requestAccess = async () => {
        if (localRequest || !tokenEndpoint) {
          const access = await RequestSharedVoiceAccess(channelCode, space);
          if (access) return JSON.parse(access);
        }
        if (!tokenEndpoint || (localRequest && !personal)) {
          throw new Error('Configura el servicio de voz compartido para alojar esta sala.');
        }
        const response = await (localRequest ? fetch(`${tokenEndpoint}?${new URLSearchParams({ room_name: roomName })}`, {
          headers: { 'X-Octopus-Local': '1' },
          cache: 'no-store',
          signal: controller.signal,
        }) : fetch(tokenEndpoint, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ room_name: roomName }),
          signal: controller.signal,
        }));
        if (!response.ok) {
          if (localRequest) {
            const detail = await response.json().catch(() => null);
            throw new Error(detail?.error || `El servicio local no pudo emitir el permiso de voz (HTTP ${response.status}).`);
          }
          const denied = response.status === 401 || response.status === 403;
          throw new Error(denied ? 'Tu sesión no tiene acceso a esta sala de voz.' : 'El servicio de voz no pudo autorizar la conexión.');
        }
        return response.json();
    };

    const connect = async () => {
      try {
        const { server_url, participant_token } = await requestAccess();
        const local = localRequest && server_url === 'ws://127.0.0.1:7880';
        if ((!local && (typeof server_url !== 'string' || !server_url.startsWith('wss://'))) ||
          typeof participant_token !== 'string' || !participant_token) {
          throw new Error('El servicio de voz devolvió una conexión inválida.');
        }
        if (controller.signal.aborted) return;
        await session.connect(server_url, participant_token, { maxRetries: 1 });
        if (controller.signal.aborted || session.name !== roomName) {
          await session.disconnect();
          if (!controller.signal.aborted) throw new Error('El servicio autorizó una sala distinta.');
          return;
        }
        try {
          await updateVoicePresence(async () => {
            if (controller.signal.aborted) return;
            await JoinVoiceSpace(presenceChannel, space);
            presenceJoined = true;
          });
        } catch (failure) {
          await session.disconnect();
          throw failure;
        }
        if (controller.signal.aborted) {
          await releasePresence();
          await session.disconnect();
          return;
        }
        // Match the existing voice flow: joining enables the microphone. A denied
        // microphone must not prevent listening to the room.
        try {
          await setParticipantMicrophone(session.localParticipant, true, micProcessor, selectedMic.current);
        } catch (failure) {
          if (!controller.signal.aborted) setError(`No se pudo activar el micrófono: ${failure?.message || 'revisa los permisos del dispositivo.'}`);
        }
        if (controller.signal.aborted) {
          await session.disconnect();
          return;
        }
        if (session.state !== 'connected') {
          await releasePresence();
          await session.disconnect();
          throw new Error('Se interrumpió la conexión de voz.');
        }
        setRoom(session);
      } catch (failure) {
        void releasePresence();
        session.off(RoomEvent.Disconnected, disconnected);
        await session.disconnect().catch(() => {});
        if (!controller.signal.aborted) {
          setError(typeof failure === 'string' ? failure : failure?.message || 'No se pudo conectar a voz.');
        }
      }
    };
    void connect();
    return () => {
      controller.abort();
      void releasePresence();
      refreshEvents.forEach((event) => session.off(event, update));
      session.off(RoomEvent.Disconnected, disconnected);
      void session.disconnect();
    };
  }, [channelCode, personal, presenceChannel, roomName, tokenEndpoint, voiceRoom.id, micProcessor]);

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo completar la operación.');
    } finally {
      setBusy(false);
    }
  };

  const local = room?.localParticipant;
  const restricted = Boolean(moderation?.muted || moderation?.deafened);
  const effectiveDeafened = deafened || Boolean(moderation?.deafened);
  useEffect(() => {
    if (local && restricted && local.isMicrophoneEnabled) {
      local.setMicrophoneEnabled(false).catch(() => setError('No se pudo silenciar el micrófono.'));
    }
  }, [local, restricted]);
  const remote = room ? [...room.remoteParticipants.values()] : [];
  const tracks = room ? [local, ...remote].flatMap((participant) =>
    [...participant.trackPublications.values()].filter(({ track, isMuted }) => track && !isMuted).map(({ track, trackSid, source }) =>
      ({ track, trackSid, source, participant }))) : [];
  const connected = room?.state === 'connected';
  const occupancy = room ? remote.length + 1 : 0;
  const microphoneEnabled = Boolean(local?.isMicrophoneEnabled);
  useEffect(() => {
    if (room) onVoiceState({ roomId: voiceRoom.id, muted: !microphoneEnabled, deafened, speaking: Boolean(local?.isSpeaking) });
  }, [room, voiceRoom.id, microphoneEnabled, deafened, local?.isSpeaking, onVoiceState]);
  useEffect(() => () => onVoiceState(null), [onVoiceState]);
  useEffect(() => {
    onOccupancy(occupancy);
    return () => onOccupancy(0);
  }, [occupancy, onOccupancy]);

  const setMicrophone = (enabled) => setParticipantMicrophone(local, enabled, micProcessor, selectedMic.current);

  const toggleDeafen = async () => {
    if (!deafened) restoreMicrophone.current = local.isMicrophoneEnabled;
    await setMicrophone(deafened && restoreMicrophone.current);
    setDeafened(!deafened);
  };

  const unavailable = busy || !connected;
  const video = {
    on: Boolean(local?.isCameraEnabled),
    disabled: unavailable,
    toggle: () => run(() => local.setCameraEnabled(!local.isCameraEnabled)),
    devices: devices.filter(({ kind, deviceId }) => kind === 'videoinput' && deviceId),
    selectedId: camera,
    changeDevice: (deviceId) => run(async () => {
      await room.switchActiveDevice('videoinput', deviceId);
      setCamera(deviceId);
    }),
  };
  const screen = {
    on: Boolean(local?.isScreenShareEnabled),
    disabled: unavailable,
    toggle: () => run(() => local.setScreenShareEnabled(!local.isScreenShareEnabled)),
  };
  const call = {
    active: Boolean(room),
    joining: !room && !error,
    joinLabel: error && !room ? 'Volver' : undefined,
    muted: !local?.isMicrophoneEnabled,
    muteDisabled: effectiveDeafened || restricted,
    deafened: effectiveDeafened,
    controlsDisabled: unavailable,
    remoteSpeaking: remote.some((participant) => participant.isSpeaking),
    toggleMute: () => run(() => setMicrophone(!local.isMicrophoneEnabled)),
    toggleDeafen: () => !moderation?.deafened && run(toggleDeafen),
    leave: onClose,
    join: onClose,
  };
  const attendees = (room ? [local, ...remote] : []).map((participant) => {
    const self = participant === local;
    const member = !self && presenceMembers.find((user) => user.code === participant.attributes.octopus_user_code);
    const renderTrack = (source) => {
      const publication = participant.getTrackPublication(source);
      return publication?.track && !publication.isMuted && <MediaTrack track={publication.track} local={self} />;
    };
    return {
      id: participant.identity,
      name: self ? profile.username || 'Tú' : participant.name || participant.identity,
      avatar: self ? profile.avatar : undefined,
      status: self ? presence : member?.voiceStatus || 'available',
      code: self ? undefined : participant.attributes.octopus_user_code,
      onFriendRequest,
      speaking: participant.isSpeaking,
      muted: !participant.isMicrophoneEnabled,
      deafened: self ? deafened : Boolean(member?.voiceDeafened || member?.adminDeafened),
      camera: renderTrack(Track.Source.Camera),
      screenShare: renderTrack(Track.Source.ScreenShare),
    };
  });
  attendees.push(...simulatedParticipants.map((participant) => ({
    id: participant.code, name: participant.name, avatar: participant.avatar, status: participant.voiceStatus,
  })));

  return (
    <VoiceStage call={call} room={{ ...voiceRoom, count: occupancy }} attendees={attendees} video={video} screen={screen}
      feedback={error ? <p role="alert">{error}</p> : room && !connected ? <p role="status">Reconectando…</p> : null}>
      {!room && !error && <Button size="sm" variant="ghost" onClick={onClose}>Cancelar</Button>}
      {room && !room.canPlaybackAudio && <Button size="sm" onClick={() => run(() => room.startAudio())}>Activar sonido</Button>}
      {tracks.filter(({ track, participant }) => track.kind === Track.Kind.Audio && participant !== local)
        .map(({ track, trackSid }) => <MediaTrack key={trackSid} track={track} deafened={effectiveDeafened} volume={playbackGain} />)}
    </VoiceStage>
  );
}
