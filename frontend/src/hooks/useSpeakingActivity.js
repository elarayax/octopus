import { useCallback, useEffect, useRef, useState } from 'react';

const SPEECH_THRESHOLD = 0.018;
const SPEECH_HOLD_MS = 350;

export function useSpeakingActivity(enabled) {
  const timers = useRef(new Map());
  const [speakers, setSpeakers] = useState(() => new Set());

  useEffect(() => {
    const pending = timers.current;
    if (!enabled) setSpeakers((current) => current.size ? new Set() : current);
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, [enabled]);

  const detect = useCallback((id, level) => {
    if (!enabled || !id || !(level >= SPEECH_THRESHOLD)) return;
    const pending = timers.current;
    if (pending.has(id)) {
      clearTimeout(pending.get(id));
    } else {
      setSpeakers((current) => new Set(current).add(id));
    }
    pending.set(id, setTimeout(() => {
      pending.delete(id);
      setSpeakers((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }, SPEECH_HOLD_MS));
  }, [enabled]);

  return { speakers, detect };
}
