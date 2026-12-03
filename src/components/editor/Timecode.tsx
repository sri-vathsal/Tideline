import { useEffect, useMemo, useRef } from 'react';
import { engine } from '../../lib/engine';
import { useEditor } from '../../lib/store';
import { docDuration } from '../../lib/timelineOps';
import { tc } from '../../lib/time';

/** Live playhead timecode. Writes straight to the DOM so playback never re-renders React. */
export function Timecode({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fps = useEditor((s) => s.project?.fps ?? 30);
  useEffect(() => {
    const set = (t: number) => {
      if (ref.current) ref.current.textContent = tc(t, fps);
    };
    set(engine.time);
    return engine.onTime(set);
  }, [fps]);
  return <span ref={ref} className={`font-mono tabular-nums ${className}`} />;
}

export function TotalTime({ className = '' }: { className?: string }) {
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const doc = useEditor((s) => s.doc);
  const total = useMemo(() => docDuration(doc), [doc]);
  return <span className={`font-mono tabular-nums ${className}`}>{tc(total, fps)}</span>;
}
