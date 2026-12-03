import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize, Pause, Play, Repeat, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { engine } from '../../lib/engine';
import { beginGesture, commit, endGesture, getState, setState, useEditor } from '../../lib/store';
import { IconBtn } from '../ui';
import { Timecode, TotalTime } from './Timecode';

export default function Preview({ compact }: { compact: boolean }) {
  const project = useEditor((s) => s.project)!;
  const playing = useEditor((s) => s.playing);
  const loop = useEditor((s) => s.loop);
  const exporting = useEditor((s) => s.exporting);
  const empty = useEditor((s) => s.doc.clips.length === 0);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [center, setCenter] = useState<{ x: boolean; y: boolean } | null>(null);
  const [volume, setVolume] = useState(engine.masterVolume);

  useEffect(() => {
    const canvas = canvasRef.current!;
    engine.attach(canvas);
    return () => engine.detach(canvas);
  }, []);

  useEffect(() => {
    engine.resize();
  }, [project.width, project.height]);

  useEffect(() => {
    const box = boxRef.current!;
    const fit = () => {
      const r = box.getBoundingClientRect();
      const pad = compact ? 16 : 32;
      const k = Math.max(0, Math.min((r.width - pad) / project.width, (r.height - pad) / project.height));
      setSize({ w: Math.max(0, Math.floor(project.width * k)), h: Math.max(0, Math.floor(project.height * k)) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [project.width, project.height, compact]);

  /** Drag on the picture to reposition the selected clip; it snaps to the frame centre. */
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || exporting) return;
    const st = getState();
    if (st.selection.length !== 1) return;
    const clip = st.doc.clips.find((c) => c.id === st.selection[0]);
    if (!clip || clip.kind === 'audio') return;
    if (st.doc.tracks.find((t) => t.id === clip.trackId)?.locked) return;
    const local = engine.time - clip.start;
    if (local < 0 || local >= clip.duration) return;
    e.preventDefault();
    engine.pause();
    const rect = canvasRef.current!.getBoundingClientRect();
    const ox = clip.x;
    const oy = clip.y;
    const sx = e.clientX;
    const sy = e.clientY;
    beginGesture();
    const move = (ev: PointerEvent) => {
      let x = Math.round((ox + ((ev.clientX - sx) / rect.width) * 100) * 10) / 10;
      let y = Math.round((oy + ((ev.clientY - sy) / rect.height) * 100) * 10) / 10;
      const cx = Math.abs(x) < 1.5;
      const cy = Math.abs(y) < 1.5;
      if (cx) x = 0;
      if (cy) y = 0;
      setCenter({ x: cx, y: cy });
      commit((d) => ({ ...d, clips: d.clips.map((c) => (c.id === clip.id ? { ...c, x, y } : c)) }), { history: false });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      endGesture();
      setCenter(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const fullscreen = () => {
    const el = boxRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink">
      <div ref={boxRef} className="relative min-h-0 flex-1 overflow-hidden bg-ink">
        <div className="flex h-full w-full items-center justify-center">
          <div className="relative shrink-0" style={{ width: size.w, height: size.h }}>
            <canvas
              ref={canvasRef}
              onPointerDown={onPointerDown}
              className="block h-full w-full touch-none rounded-sm bg-black shadow-[0_0_0_1px_var(--color-line-strong)]"
            />
            {center?.x && <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-align" />}
            {center?.y && <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-align" />}
            {center && (center.x || center.y) && (
              <div className="pointer-events-none absolute left-2 top-2 rounded bg-align px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">
                CENTRED {center.x && center.y ? 'X·Y' : center.x ? 'X' : 'Y'}
              </div>
            )}
            {empty && !exporting && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-6 text-center">
                <p className="font-display text-2xl font-bold uppercase tracking-wide text-fg">Empty timeline</p>
                <p className="text-sm text-muted">Add a clip from the library to start cutting.</p>
              </div>
            )}
            {exporting && (
              <div className="pointer-events-none absolute left-2 top-2 flex items-center gap-1.5 rounded bg-miss px-2 py-1 font-mono text-[11px] font-bold text-ink">
                <span className="h-2 w-2 animate-pulse rounded-full bg-ink" /> RENDERING
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex h-12 shrink-0 items-center gap-1 border-t border-line bg-panel px-2 sm:px-3">
        <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <Timecode className="text-sm font-bold text-tape sm:text-base" />
          <span className="hidden text-xs text-faint sm:inline">/</span>
          <TotalTime className="hidden text-xs text-muted sm:inline" />
        </div>
        <div className="flex items-center gap-0.5">
          <IconBtn label="Go to start (Home)" disabled={exporting} onClick={() => { engine.pause(); engine.seek(0); }}>
            <SkipBack size={17} />
          </IconBtn>
          <IconBtn label="Back one frame (←)" disabled={exporting} onClick={() => engine.step(-1)}>
            <ChevronLeft size={19} />
          </IconBtn>
          <button
            type="button"
            aria-label={playing ? 'Pause (Space)' : 'Play (Space)'}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
            disabled={exporting || empty}
            onClick={() => engine.toggle()}
            className="mx-1 grid h-9 w-9 place-items-center rounded-full bg-tape text-tape-ink transition-colors hover:bg-[#ffd964] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="translate-x-px" />}
          </button>
          <IconBtn label="Forward one frame (→)" disabled={exporting} onClick={() => engine.step(1)}>
            <ChevronRight size={19} />
          </IconBtn>
          <IconBtn label="Go to end (End)" disabled={exporting} onClick={() => { engine.pause(); engine.seek(engine.duration); }}>
            <SkipForward size={17} />
          </IconBtn>
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-end gap-0.5">
          <IconBtn label="Loop playback (L)" active={loop} disabled={exporting} onClick={() => setState({ loop: !loop })}>
            <Repeat size={16} />
          </IconBtn>
          {!compact && (
            <div className="flex items-center gap-1">
              <IconBtn
                label={volume === 0 ? 'Unmute preview' : 'Mute preview'}
                onClick={() => {
                  const v = volume === 0 ? 1 : 0;
                  setVolume(v);
                  engine.setMasterVolume(v);
                }}
              >
                {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </IconBtn>
              <input
                type="range"
                aria-label="Preview volume"
                className="rng w-20"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  engine.setMasterVolume(v);
                }}
              />
            </div>
          )}
          <IconBtn label="Fullscreen preview" onClick={fullscreen}>
            <Maximize size={16} />
          </IconBtn>
        </div>
      </div>
    </div>
  );
}
