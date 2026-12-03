import { useEffect, useState } from 'react';
import { engine } from './engine';

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(query).matches : false));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** Playhead time as React state, throttled while playing so panels stay cheap. */
export function useEngineTime(hz = 10): number {
  const [t, setT] = useState(engine.time);
  useEffect(() => {
    let last = 0;
    setT(engine.time);
    return engine.onTime((time) => {
      const now = performance.now();
      if (!engine.playing || now - last >= 1000 / hz) {
        last = now;
        setT(time);
      }
    });
  }, [hz]);
  return t;
}
