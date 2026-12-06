import { useState, useCallback, useRef } from 'react';
import { useAudioPrefs } from './useAudioPrefs';
import { useAudioDevices } from './useAudioDevices';
import { useAudioPlayback } from './useAudioPlayback';
import { useMicCapture } from './useMicCapture';
import { SetVoicePresence } from '../../wailsjs/go/main/App';
import voiceJoinSound from '../assets/sounds/voice-join.mp3';
import voiceLeaveSound from '../assets/sounds/voice-leave.mp3';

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
  const playback = useAudioPlayback(prefs.playbackGain);

  const [active, setActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const joiningRef = useRef(false);
  const mic = useMicCapture({ gain: prefs.micGain, muted });

  const join = useCallback(async () => {
    if (joiningRef.current || active) return;
    joiningRef.current = true;
    try {
      await mic.start(devices.selectedId);
      await playback.resume();
      await SetVoicePresence(true);
      devices.refresh(); // tras el permiso aparecen los nombres de los micrófonos
      setMuted(false);
      setActive(true);
      playLocalSound(voiceJoinSound);
    } catch (err) {
      notify(`Error activando micrófono: ${err.message}`, 'error');
    } finally {
      joiningRef.current = false;
    }
  }, [active, mic, playback, devices, notify]);

  const leave = useCallback(() => {
    mic.stop();
    SetVoicePresence(false).catch((err) => console.error('SetVoicePresence:', err));
    setActive(false);
    playLocalSound(voiceLeaveSound);
  }, [mic]);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);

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
    muted,
    remoteSpeaking: playback.remoteSpeaking,
    devices: devices.devices,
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
  };
}
