import { useState, useCallback, useEffect, useRef } from 'react';
import { useAudioPrefs } from './useAudioPrefs';
import { useAudioDevices } from './useAudioDevices';
import { useAudioPlayback } from './useAudioPlayback';
import { useMicCapture } from './useMicCapture';
import { useSpeakingActivity } from './useSpeakingActivity';
import { JoinVoiceSpace, SetVoicePresence } from '../../wailsjs/go/main/App';
import voiceJoinSound from '../assets/sounds/voice-join.mp3';
import voiceLeaveSound from '../assets/sounds/voice-leave.mp3';

const AWAY_DELAY_MS = 5 * 60 * 1000;

function playLocalSound(source) {
  try {
    new Audio(source).play()?.catch((error) => console.debug('No se pudo reproducir el sonido de voz:', error));
  } catch (error) {
    console.debug('No se pudo iniciar el sonido de voz:', error);
  }
}

export function useVoiceCall({ notify }) {
  const prefs = useAudioPrefs();
  const devices = useAudioDevices();
  const [active, setActive] = useState(false);
  const [roomId, setRoomId] = useState('');
  const [joining, setJoining] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [moderation, setModeration] = useState({ muted: false, deafened: false });
  const [away, setAway] = useState(false);
  const muted = micMuted || deafened;
  const effectiveMuted = muted || moderation.muted || moderation.deafened;
  const playback = useAudioPlayback(active && !deafened && !moderation.deafened ? prefs.playbackGain : 0, active);
  const { speakers, detect } = useSpeakingActivity(active && !muted);
  const joiningRef = useRef(false);
  const mic = useMicCapture({ gain: prefs.micGain, muted: !active || effectiveMuted, onLevel: (level) => detect('self', level) });

  useEffect(() => {
    if (!active || !muted) {
      setAway(false);
      return;
    }
    const timer = setTimeout(() => setAway(true), AWAY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [active, muted]);

  const join = useCallback(async (channel, space = '') => {
    if (joiningRef.current || (active && roomId === space)) return;
    joiningRef.current = true;
    setJoining(true);
    try {
      if (!active) {
        await mic.start(devices.selectedId);
        await playback.resume();
      }
      await JoinVoiceSpace(channel, space);
      devices.refresh(); // tras el permiso aparecen los nombres de los micrófonos
      if (!active) {
        setMicMuted(false);
        setDeafened(false);
        playLocalSound(voiceJoinSound);
      }
      setRoomId(space);
      setActive(true);
    } catch (err) {
      if (!active) mic.stop();
      notify(`No se pudo entrar a voz: ${err?.message ?? err}`, 'error');
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  }, [active, roomId, mic, playback, devices, notify]);

  const leave = useCallback(() => {
    mic.stop();
    SetVoicePresence(false).catch((err) => console.error('SetVoicePresence:', err));
    setActive(false);
    setRoomId('');
    setModeration({ muted: false, deafened: false });
    playLocalSound(voiceLeaveSound);
  }, [mic]);

  const toggleMute = () => {
    if (deafened) {
      setDeafened(false);
      setMicMuted(false);
    } else {
      setMicMuted((current) => !current);
    }
  };

  const toggleDeafen = () => setDeafened((current) => !current);
  const applyModeration = useCallback((action, space, adminMuted, adminDeafened) => {
    setModeration({ muted: adminMuted, deafened: adminDeafened });
    if (action === 'move') setRoomId(space);
  }, []);

  const changeDevice = useCallback(
    async (id) => {
      devices.setSelectedId(id);
      if (!active) return;
      try {
        await mic.start(id);
      } catch (err) {
        notify(`Error cambiando de micrófono: ${err.message}`, 'error');
      }
    },
    [active, mic, devices, notify]
  );

  return {
    active,
    roomId,
    joining,
    muted,
    deafened,
    moderation,
    applyModeration,
    automaticPresence: active && (deafened ? 'busy' : muted && away ? 'away' : null),
    speaking: active && !effectiveMuted && speakers.has('self'),
    remoteSpeakers: playback.speakers,
    remoteSpeaking: active && playback.speakers.size > 0,
    devices: devices.devices,
    outputs: devices.outputs,
    outputId: devices.outputId,
    setOutputId: devices.setOutputId,
    selectedId: devices.selectedId,
    refreshDevices: devices.refresh,
    changeDevice,
    micGain: prefs.micGain,
    setMicGain: prefs.setMicGain,
    playbackGain: prefs.playbackGain,
    setPlaybackGain: prefs.setPlaybackGain,
    meterRef: mic.meterRef,
    join,
    leave,
    toggleMute,
    toggleDeafen,
  };
}
