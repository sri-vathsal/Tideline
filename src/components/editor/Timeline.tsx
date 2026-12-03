import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Film,
  Flag,
  Image as ImageIcon,
  Lock,
  LockOpen,
  Magnet,
  Maximize2,
  Minus,
  Music,
  Plus,
  Ruler,
  Scissors,
  Square,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { engine } from '../../lib/engine';
import { beginGesture, commit, endGesture, getState, setState, useEditor, type DragInfo } from '../../lib/store';
import {
  addMarker,
  addTrack,
  deleteSelected,
  duplicateSelected,
  mediaClipDuration,
  notify,
  patchMarker,
  patchTrack,
  removeMarker,
  removeTrack,
  splitAtPlayhead,
  trimLimits,
  trimStartTo,
} from '../../lib/actions';
import {
  EPS,
  analyze,
  clipEnd,
  docDuration,
  findSnap,
  freeSlot,
  groupBounds,
  neighbours,
  snapPoints,
  type SnapPoint,
} from '../../lib/timelineOps';
import { clamp, delta, frameOf, q, span, tc } from '../../lib/time';
import { trackKindFor } from '../../lib/doc';
import { useFilmstrip, useWaveform, wavePath } from '../../lib/thumbs';
import { MARKER_COLORS } from '../../lib/presets';
import type { Clip, MediaItem, TimelineDoc, Track, TrackKind } from '../../lib/types';
import { IconBtn } from '../ui';
import { Timecode, TotalTime } from './Timecode';

export const MIN_PPS = 6;
export const MAX_PPS = 400;
const SNAP_PX = 9;
const RULER_H = 28;
const ALIGN_H = 18;
const TOP = RULER_H + ALIGN_H;

type DragMode = DragInfo['mode'];

/* Shared with the media library (drag-to-timeline) and the keyboard shortcuts. */
const lanes = new Map<string, HTMLElement>();
let scrollEl: HTMLDivElement | null = null;
let contentEl: HTMLDivElement | null = null;
let headerWidth = 136;
let pendingScroll: number | null = null;

export function timeAtClientX(x: number): number {
  if (!contentEl) return 0;
  return (x - contentEl.getBoundingClientRect().left - headerWidth) / getState().pps;
}

export function zoomTo(next: number, clientX?: number) {
  const st = getState();
  const pps = clamp(next, MIN_PPS, MAX_PPS);
  if (scrollEl) {
    const lane = scrollEl.clientWidth - headerWidth;
    let anchor: number;
    if (clientX != null) anchor = clientX - scrollEl.getBoundingClientRect().left - headerWidth;
    else {
      const px = engine.time * st.pps - scrollEl.scrollLeft;
      anchor = px >= 0 && px <= lane ? px : lane / 2;
    }
    const t = (scrollEl.scrollLeft + anchor) / st.pps;
    pendingScroll = t * pps - anchor;
  }
  setState({ pps });
}

export function fitTimeline() {
  const total = Math.max(docDuration(getState().doc), 4);
  const lane = (scrollEl?.clientWidth ?? 900) - headerWidth - 48;
  pendingScroll = 0;
  setState({ pps: clamp(lane / total, MIN_PPS, MAX_PPS) });
  if (scrollEl) scrollEl.scrollLeft = 0;
}

/** Where a library item would land if dropped at this screen position. */
export function dropTargetAt(x: number, y: number, media: MediaItem): { trackId: string; start: number; duration: number } | null {
  const st = getState();
  if (!st.project || !scrollEl) return null;
  const box = scrollEl.getBoundingClientRect();
  if (x < box.left + headerWidth || x > box.right || y < box.top || y > box.bottom) return null;
  const fps = st.project.fps;
  const want = trackKindFor(media.kind);
  for (const tr of st.doc.tracks) {
    const el = lanes.get(tr.id);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (y < r.top || y > r.bottom) continue;
    if (tr.kind !== want || tr.locked) return null;
    const duration = mediaClipDuration(media, fps);
    let start = Math.max(0, timeAtClientX(x) - Math.min(duration / 2, 24 / st.pps));
    if (st.snapping) {
      const s = findSnap([start, start + duration], snapPoints(st.doc, new Set(), engine.time), SNAP_PX / st.pps);
      if (s) start += s.delta;
    }
    const others = st.doc.clips.filter((c) => c.trackId === tr.id);
    start = q(freeSlot(others, q(Math.max(0, start), fps), duration), fps);
    return { trackId: tr.id, start, duration };
  }
  return null;
}

const rowH = (kind: TrackKind, compact: boolean) => (kind === 'video' ? (compact ? 52 : 56) : 44);

function pickStep(pps: number, fps: number): number {
  const cands = [1 / fps, 2 / fps, 5 / fps, 10 / fps, ...(fps % 2 === 0 ? [0.5] : []), 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  return cands.find((s) => s * pps >= 84) ?? 600;
}

const KIND_ICON = { video: Film, image: ImageIcon, audio: Music, text: Type, solid: Square } as const;

/* ------------------------------------------------------------------ clip */

interface ClipProps {
  clip: Clip;
  pps: number;
  fps: number;
  selected: boolean;
  live: boolean;
  dragging: boolean;
  locked: boolean;
  media: MediaItem | undefined;
  h: number;
  winL: number;
  winR: number;
  onDown: (e: React.PointerEvent, clip: Clip, mode: DragMode) => void;
}

const ClipView = memo(function ClipView({ clip, pps, fps, selected, live, dragging, locked, media, h, winL, winR, onDown }: ClipProps) {
  const left = clip.start * pps;
  const width = Math.max(3, clip.duration * pps);
  const strip = useFilmstrip(clip.kind === 'video' ? media : null);
  const wave = useWaveform(clip.kind === 'audio' ? media : null);
  const waveState = wave?.state;
  const path = useMemo(
    () => (wave && waveState === 'ready' ? wavePath(wave, clip.in, clip.in + clip.duration * clip.speed) : null),
    [wave, waveState, clip.in, clip.duration, clip.speed],
  );
  const Icon = KIND_ICON[clip.kind];

  let body: ReactNode = null;
  if (clip.kind === 'video' && strip && strip.frames.length) {
    const aspect = media && media.width && media.height ? media.width / media.height : 16 / 9;
    const tw = Math.max(24, Math.round((h - 8) * aspect));
    const first = Math.max(0, Math.floor((winL - left) / tw));
    const last = Math.min(Math.ceil(width / tw), Math.ceil((winR - left) / tw));
    const tiles: ReactNode[] = [];
    for (let i = first; i < last; i++) {
      const srcT = clip.in + (((i + 0.5) * tw) / pps) * clip.speed;
      let best = strip.frames[0];
      for (const f of strip.frames) if (Math.abs(f.t - srcT) < Math.abs(best.t - srcT)) best = f;
      tiles.push(
        <div key={i} className="absolute inset-y-0 bg-cover bg-center" style={{ left: i * tw, width: tw + 1, backgroundImage: `url(${best.url})` }} />,
      );
    }
    body = tiles;
  } else if (clip.kind === 'image' && media) {
    body = (
      <div
        className="absolute inset-0"
        style={{ backgroundImage: `url("${media.thumb || media.url}")`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }}
      />
    );
  } else if (clip.kind === 'audio' && path) {
    body = (
      <svg className="absolute inset-x-0 bottom-0 w-full" style={{ top: 16, height: h - 8 - 16 }} viewBox={`0 0 ${path.n} 2`} preserveAspectRatio="none">
        <path d={path.d} fill="rgb(255 255 255 / 0.72)" />
      </svg>
    );
  } else if (clip.kind === 'text' && clip.text) {
    body = (
      <div className="absolute inset-x-2 bottom-1.5 truncate text-[11px] italic text-white/90">
        {clip.text.content.replace(/\n/g, ' · ')}
      </div>
    );
  } else if (clip.kind === 'solid') {
    body = <div className="absolute bottom-1.5 left-2 h-3.5 w-7 rounded-sm ring-1 ring-white/50" style={{ background: clip.color }} />;
  }

  const handleW = width < 30 ? 5 : 10;
  const offline = (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'audio') && !media;

  return (
    <div
      className={`clip ${selected ? 'is-selected' : ''} ${live ? 'is-live' : ''} ${dragging ? 'is-dragging' : ''} ${locked ? 'is-locked' : ''}`}
      data-kind={clip.kind}
      data-clip={clip.id}
      style={{ left, width, touchAction: selected && !locked ? 'none' : 'pan-x pan-y' }}
      title={`${clip.name} — ${tc(clip.start, fps)} → ${tc(clipEnd(clip), fps)} (${span(clip.duration, fps)})`}
      onPointerDown={(e) => onDown(e, clip, 'move')}
    >
      {body}
      {clip.fadeIn > 0 && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0"
          style={{ width: Math.min(width, clip.fadeIn * pps), background: 'linear-gradient(to right, rgb(0 0 0 / 0.7), transparent)' }}
        />
      )}
      {clip.fadeOut > 0 && (
        <div
          className="pointer-events-none absolute inset-y-0 right-0"
          style={{ width: Math.min(width, clip.fadeOut * pps), background: 'linear-gradient(to left, rgb(0 0 0 / 0.7), transparent)' }}
        />
      )}
      {width > 26 && (
        <div className="clip-label">
          <Icon size={11} className="shrink-0" />
          <span className="min-w-0 truncate">{offline ? 'Media offline' : clip.name}</span>
          {clip.speed !== 1 && width > 120 && <span className="shrink-0 rounded bg-black/50 px-1 font-mono text-[9px]">{clip.speed}×</span>}
          {(clip.muted || clip.volume === 0) && clip.kind !== 'text' && width > 90 && <VolumeX size={10} className="shrink-0" />}
          {width > 130 && <span className="ml-auto shrink-0 pl-2 font-mono text-[10px] font-medium text-white/90">{span(clip.duration, fps)}</span>}
        </div>
      )}
      {!locked && (
        <>
          <div className="clip-handle left-0" style={{ width: handleW }} onPointerDown={(e) => onDown(e, clip, 'trim-l')} />
          <div
            className="clip-handle right-0 [&::after]:left-auto [&::after]:right-[3px]"
            style={{ width: handleW }}
            onPointerDown={(e) => onDown(e, clip, 'trim-r')}
          />
        </>
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ playhead */

function Playhead({ pps, offset, head }: { pps: number; offset: number; head?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const set = (t: number) => {
      if (ref.current) ref.current.style.transform = `translateX(${(offset + t * pps).toFixed(2)}px)`;
    };
    set(engine.time);
    return engine.onTime(set);
  }, [pps, offset]);
  if (head) {
    return (
      <div ref={ref} className="pointer-events-none absolute bottom-0 left-0 z-10">
        <div className="h-3.5 w-3.5 -translate-x-1/2 bg-tape [clip-path:polygon(0_0,100%_0,100%_55%,50%_100%,0_55%)]" />
      </div>
    );
  }
  return <div ref={ref} data-playhead className="pointer-events-none absolute bottom-0 left-0 top-0 z-[34] -ml-px w-0.5 bg-tape" />;
}

/* ------------------------------------------------------------------ track header */

function TrackHeader({ tr, h, w, compact, clipCount }: { tr: Track; h: number; w: number; compact: boolean; clipCount: number }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(tr.name);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setName(tr.name), [tr.name]);
  useEffect(() => {
    if (!confirm) return;
    const id = window.setTimeout(() => setConfirm(false), 2600);
    return () => window.clearTimeout(id);
  }, [confirm]);
  const save = () => {
    setEditing(false);
    const next = name.trim();
    if (next && next !== tr.name) patchTrack(tr.id, { name: next.slice(0, 24) });
    else setName(tr.name);
  };
  const btn = `grid place-items-center rounded text-muted hover:bg-hover hover:text-fg ${compact ? 'h-6 w-6' : 'h-6 w-6'}`;
  const on = 'text-tape hover:text-tape';
  return (
    <div
      className="sticky left-0 z-40 flex shrink-0 flex-col justify-center gap-0.5 border-b border-r border-line bg-panel px-1.5 sm:px-2"
      style={{ width: w, height: h }}
    >
      <div className="flex items-center gap-1">
        <span
          className={`grid h-4 w-4 shrink-0 place-items-center rounded-sm font-mono text-[9px] font-bold ${
            tr.kind === 'video' ? 'bg-clip-video text-white' : 'bg-clip-audio text-white'
          }`}
        >
          {tr.kind === 'video' ? 'V' : 'A'}
        </span>
        {editing ? (
          <input
            autoFocus
            aria-label="Track name"
            className="h-5 min-w-0 flex-1 rounded border border-tape bg-well px-1 text-[11px] text-fg outline-none"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
              if (e.key === 'Escape') {
                setName(tr.name);
                setEditing(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left text-[11px] font-semibold text-fg"
            title="Double-click to rename"
            onDoubleClick={() => setEditing(true)}
          >
            {tr.name}
          </button>
        )}
        {!compact &&
          (confirm ? (
            <button
              type="button"
              className="h-5 shrink-0 rounded bg-miss px-1 text-[9px] font-bold uppercase text-ink"
              onClick={() => removeTrack(tr.id)}
            >
              Sure?
            </button>
          ) : (
            <button
              type="button"
              className="grid h-5 w-5 shrink-0 place-items-center rounded text-faint hover:bg-hover hover:text-miss"
              title="Delete track"
              aria-label={`Delete track ${tr.name}`}
              onClick={() => (clipCount ? setConfirm(true) : removeTrack(tr.id))}
            >
              <X size={12} />
            </button>
          ))}
      </div>
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          className={`${btn} ${tr.muted ? on : ''}`}
          aria-pressed={tr.muted}
          title={tr.muted ? 'Unmute track' : 'Mute track'}
          aria-label={`${tr.muted ? 'Unmute' : 'Mute'} ${tr.name}`}
          onClick={() => patchTrack(tr.id, { muted: !tr.muted })}
        >
          {tr.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>
        {tr.kind === 'video' && (
          <button
            type="button"
            className={`${btn} ${tr.hidden ? on : ''}`}
            aria-pressed={tr.hidden}
            title={tr.hidden ? 'Show track' : 'Hide track'}
            aria-label={`${tr.hidden ? 'Show' : 'Hide'} ${tr.name}`}
            onClick={() => patchTrack(tr.id, { hidden: !tr.hidden })}
          >
            {tr.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        )}
        <button
          type="button"
          className={`${btn} ${tr.locked ? on : ''}`}
          aria-pressed={tr.locked}
          title={tr.locked ? 'Unlock track' : 'Lock track'}
          aria-label={`${tr.locked ? 'Unlock' : 'Lock'} ${tr.name}`}
          onClick={() => patchTrack(tr.id, { locked: !tr.locked })}
        >
          {tr.locked ? <Lock size={13} /> : <LockOpen size={13} />}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ live alignment readout */

interface Row {
  tr: Track;
  top: number;
  h: number;
}

function DragHud({
  drag,
  doc,
  fps,
  pps,
  offset,
  rows,
  view,
}: {
  drag: DragInfo;
  doc: TimelineDoc;
  fps: number;
  pps: number;
  offset: number;
  rows: Row[];
  view: { x: number; y: number; w: number };
}) {
  const clip = doc.clips.find((c) => c.id === drag.clipId);
  const row = clip && rows.find((r) => r.tr.id === clip.trackId);
  if (!clip || !row) return null;
  const { prev, next } = neighbours(doc, clip);
  const prevEnd = prev ? clipEnd(prev) : 0;
  const gapPrev = clip.start - prevEnd;
  const gapNext = next ? next.start - clipEnd(clip) : null;
  const d = drag.mode === 'trim-r' ? clipEnd(clip) - drag.originEnd : clip.start - drag.originStart;
  const fs = frameOf(clip.start, fps);
  const fe = frameOf(clipEnd(clip), fps);
  const hits = drag.guides.filter((g) => {
    const f = frameOf(g.time, fps);
    return (drag.mode !== 'trim-r' && f === fs) || (drag.mode !== 'trim-l' && f === fe);
  });
  // Name the most useful thing it met: another track's clip first, then a marker or the playhead.
  const best =
    hits.find((g) => g.clipId && g.trackId !== clip.trackId) ??
    hits.find((g) => g.kind === 'marker' || g.kind === 'playhead') ??
    hits[0];
  const more = best ? new Set(hits.filter((g) => g !== best).map((g) => g.label)).size : 0;

  const W = Math.min(276, view.w - 12);
  const H = best ? 82 : 60;
  const left = clamp(offset + clip.start * pps + 10, view.x + offset + 4, Math.max(view.x + 4, view.x + view.w - W - 8));
  let top = row.top - H - 6;
  if (top < view.y + TOP + 4) top = row.top + row.h + 6;
  const flush = (v: number) => frameOf(v, fps) === 0;

  const measure = (from: number, to: number, key: string) => {
    const w = (to - from) * pps;
    if (w < 2) return null;
    return (
      <div
        key={key}
        className="pointer-events-none absolute z-[33] flex items-center"
        style={{ left: offset + from * pps, width: w, top: row.top + row.h / 2 - 7, height: 14 }}
      >
        <div className="h-full w-px bg-tape" />
        <div className="h-px flex-1 bg-tape" />
        {w > 58 && <span className="rounded-sm bg-tape px-1 font-mono text-[10px] font-bold leading-[14px] text-tape-ink">{span(to - from, fps)}</span>}
        <div className="h-px flex-1 bg-tape" />
        <div className="h-full w-px bg-tape" />
      </div>
    );
  };

  return (
    <>
      {gapPrev > EPS && measure(prevEnd, clip.start, 'gp')}
      {gapNext != null && gapNext > EPS && measure(clipEnd(clip), next!.start, 'gn')}
      <div
        data-hud
        className="pointer-events-none absolute z-[45] rounded-lg border border-line-strong bg-ink/95 px-2.5 py-2 font-mono text-[11px] shadow-xl"
        style={{ left, top, width: W }}
      >
        <div className="grid grid-cols-4 gap-x-2 tabular-nums">
          {(
            [
              ['IN', tc(clip.start, fps), drag.mode !== 'trim-r'],
              ['OUT', tc(clipEnd(clip), fps), drag.mode !== 'trim-l'],
              ['DUR', span(clip.duration, fps), drag.mode !== 'move'],
              ['Δ', delta(d, fps), true],
            ] as const
          ).map(([k, v, hot]) => (
            <div key={k} className="min-w-0">
              <div className="text-[9px] font-bold tracking-widest text-muted">{k}</div>
              <div className={`truncate font-bold ${hot ? 'text-tape' : 'text-fg'}`}>{v}</div>
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-line pt-1.5 text-[10px] text-muted">
          <span className={flush(gapPrev) ? 'text-align' : ''}>◀ {flush(gapPrev) ? 'flush' : `${span(gapPrev, fps)} gap`}</span>
          <span className={gapNext != null && flush(gapNext) ? 'text-align' : ''}>
            {gapNext == null ? 'open' : flush(gapNext) ? 'flush' : `${span(gapNext, fps)} gap`} ▶
          </span>
        </div>
        {best && (
          <div className="mt-1.5 flex items-center gap-1.5 rounded bg-align/15 px-1.5 py-1 text-[10px] font-bold text-align">
            <span className="h-1.5 w-1.5 shrink-0 rotate-45 bg-align" />
            <span className="truncate">ALIGNED · {best.label}</span>
            {more > 0 && <span className="ml-auto shrink-0">+{more}</span>}
          </div>
        )}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ toolbar */

function Toolbar({ compact }: { compact: boolean }) {
  const selCount = useEditor((s) => s.selection.length);
  const snapping = useEditor((s) => s.snapping);
  const guides = useEditor((s) => s.guides);
  const pps = useEditor((s) => s.pps);
  return (
    <div className="thin-scroll flex h-10 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line bg-panel px-2">
      <IconBtn label="Split at playhead (S)" onClick={splitAtPlayhead}>
        <Scissors size={16} />
      </IconBtn>
      <IconBtn label="Duplicate (Ctrl/⌘ D)" disabled={!selCount} onClick={duplicateSelected}>
        <Copy size={16} />
      </IconBtn>
      <IconBtn label="Delete (Del) · Shift+Del closes the gap" disabled={!selCount} onClick={() => deleteSelected(false)}>
        <Trash2 size={16} />
      </IconBtn>
      <span className="mx-1 h-5 w-px shrink-0 bg-line" />
      <IconBtn label="Add marker at playhead (M)" onClick={addMarker}>
        <Flag size={16} />
      </IconBtn>
      <IconBtn label={`Snapping ${snapping ? 'on' : 'off'} (N)`} active={snapping} onClick={() => setState({ snapping: !snapping })}>
        <Magnet size={16} />
      </IconBtn>
      <IconBtn label={`Alignment guides ${guides ? 'on' : 'off'} (G)`} active={guides} onClick={() => setState({ guides: !guides })}>
        <Ruler size={16} />
      </IconBtn>
      <span className="mx-1 h-5 w-px shrink-0 bg-line" />
      <button type="button" className="flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold text-muted hover:bg-hover hover:text-fg" onClick={() => addTrack('video')}>
        <Plus size={14} /> Video{!compact && ' track'}
      </button>
      <button type="button" className="flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold text-muted hover:bg-hover hover:text-fg" onClick={() => addTrack('audio')}>
        <Plus size={14} /> Audio{!compact && ' track'}
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-0.5 pl-3">
        {!compact && (
          <span className="mr-2 flex items-baseline gap-1.5 text-xs">
            <Timecode className="font-bold text-fg" />
            <span className="text-faint">/</span>
            <TotalTime className="text-muted" />
          </span>
        )}
        <IconBtn label="Zoom out (−)" onClick={() => zoomTo(pps / 1.35)}>
          <Minus size={16} />
        </IconBtn>
        {!compact && (
          <input
            type="range"
            aria-label="Timeline zoom"
            className="rng w-28"
            min={Math.log(MIN_PPS)}
            max={Math.log(MAX_PPS)}
            step={0.01}
            value={Math.log(pps)}
            onChange={(e) => zoomTo(Math.exp(Number(e.target.value)))}
          />
        )}
        <IconBtn label="Zoom in (+)" onClick={() => zoomTo(pps * 1.35)}>
          <Plus size={16} />
        </IconBtn>
        <IconBtn label="Fit timeline to window (Shift+Z)" onClick={fitTimeline}>
          <Maximize2 size={15} />
        </IconBtn>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ timeline */

export default function Timeline({ compact }: { compact: boolean }) {
  const doc = useEditor((s) => s.doc);
  const pps = useEditor((s) => s.pps);
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const selection = useEditor((s) => s.selection);
  const drag = useEditor((s) => s.drag);
  const libDrag = useEditor((s) => s.libDrag);
  const guidesOn = useEditor((s) => s.guides);
  const liveIds = useEditor((s) => s.liveIds);
  const mediaById = useEditor((s) => s.mediaById);
  const playing = useEditor((s) => s.playing);
  const exporting = useEditor((s) => s.exporting);

  const headerW = compact ? 82 : 136;
  headerWidth = headerW;
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pointerType = useRef('mouse');
  const [view, setView] = useState({ x: 0, y: 0, w: 900 });
  const [markerOpen, setMarkerOpen] = useState<string | null>(null);

  const duration = useMemo(() => docDuration(doc), [doc]);
  const analysis = useMemo(() => analyze(doc, fps, selection), [doc, fps, selection]);
  const rows = useMemo<Row[]>(() => {
    let top = TOP;
    return doc.tracks.map((tr) => {
      const h = rowH(tr.kind, compact);
      const row = { tr, top, h };
      top += h;
      return row;
    });
  }, [doc.tracks, compact]);

  const laneView = Math.max(100, view.w - headerW);
  const laneW = Math.max(Math.max(duration + 12, 30) * pps, laneView);
  const selSet = useMemo(() => new Set(selection), [selection]);
  const liveSet = useMemo(() => new Set(liveIds), [liveIds]);
  const winL = Math.floor(view.x / 400) * 400 - 400;
  const winR = winL + laneView + 1200;

  /* register DOM for the shared helpers + track scroll/resize */
  useLayoutEffect(() => {
    const el = scrollRef.current!;
    scrollEl = el;
    contentEl = contentRef.current;
    let raf = 0;
    const read = () => {
      raf = 0;
      setView((v) => (v.x === el.scrollLeft && v.y === el.scrollTop && v.w === el.clientWidth ? v : { x: el.scrollLeft, y: el.scrollTop, w: el.clientWidth }));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      zoomTo(getState().pps * Math.exp(-e.deltaY * 0.0035), e.clientX);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', onWheel);
      ro.disconnect();
      cancelAnimationFrame(raf);
      if (scrollEl === el) scrollEl = null;
      contentEl = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (pendingScroll != null && scrollRef.current) {
      scrollRef.current.scrollLeft = Math.max(0, pendingScroll);
      pendingScroll = null;
    }
  }, [pps]);

  useEffect(() => {
    fitTimeline();
  }, []);

  /* keep the playhead in view during playback */
  useEffect(() => {
    if (!playing) return;
    return engine.onTime((t) => {
      const el = scrollRef.current;
      if (!el) return;
      const x = t * getState().pps;
      const lane = el.clientWidth - headerWidth;
      if (x > el.scrollLeft + lane - 24 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 48);
    });
  }, [playing]);

  /* ------------------------------------------------ scrubbing */
  const scrub = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0 || getState().exporting) return;
    e.preventDefault();
    engine.pause();
    const go = (x: number, free: boolean) => {
      const st = getState();
      const f = st.project?.fps ?? 30;
      let t = Math.max(0, timeAtClientX(x));
      if (st.snapping && !free) {
        const s = findSnap([t], snapPoints(st.doc, new Set(), null), 6 / st.pps);
        if (s) t += s.delta;
      }
      engine.seek(q(t, f));
    };
    go(e.clientX, e.shiftKey);
    const move = (ev: PointerEvent) => go(ev.clientX, ev.shiftKey);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, []);

  /* ------------------------------------------------ clip move / trim */
  const onClipDown = useCallback((e: React.PointerEvent, clip: Clip, mode: DragMode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const st = getState();
    if (st.exporting) return;
    const track = st.doc.tracks.find((t) => t.id === clip.trackId);
    let sel = st.selection;
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      setState({ selection: sel.includes(clip.id) ? sel.filter((i) => i !== clip.id) : [...sel, clip.id] });
      return;
    }
    const wasSelected = sel.includes(clip.id);
    if (!wasSelected) {
      sel = [clip.id];
      setState({ selection: sel });
    }
    if (track?.locked) {
      notify('That track is locked', 'warn');
      return;
    }
    if (e.pointerType === 'touch' && !wasSelected) return; // first tap selects, second drags
    e.preventDefault();

    const fps = st.project?.fps ?? 30;
    const base = st.doc;
    const origin = clip;
    const originEnd = clipEnd(origin);
    const media = origin.mediaId != null ? st.mediaById.get(origin.mediaId) : undefined;
    const group = mode === 'move' && sel.length > 1 ? new Set(sel) : null;
    const groupClips = group ? base.clips.filter((c) => group.has(c.id)) : [];
    const bounds = group ? groupBounds(base, group) : null;
    const limits = trimLimits(base, origin, media, fps);
    const points = snapPoints(base, group ?? new Set([origin.id]), engine.time);
    const startT = timeAtClientX(e.clientX);
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    beginGesture();

    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - sx) < 3 && Math.abs(ev.clientY - sy) < 3) return;
      moved = true;
      const now = getState();
      const pps = now.pps;
      const dt = timeAtClientX(ev.clientX) - startT;
      const snap = now.snapping !== (ev.ctrlKey || ev.metaKey);
      const thr = SNAP_PX / pps;

      if (scrollEl) {
        const r = scrollEl.getBoundingClientRect();
        if (ev.clientX > r.right - 28) scrollEl.scrollLeft += 14;
        else if (ev.clientX < r.left + headerWidth + 20) scrollEl.scrollLeft -= 14;
      }

      let start = origin.start;
      let end = originEnd;

      if (mode === 'move' && group && bounds) {
        let d = dt;
        if (snap) {
          const s = findSnap(groupClips.flatMap((c) => [c.start + d, clipEnd(c) + d]), points, thr);
          if (s) d += s.delta;
        }
        d = clamp(Math.round(d * fps) / fps, bounds[0], bounds[1]);
        commit((doc) => ({ ...doc, clips: doc.clips.map((c) => (group.has(c.id) ? { ...c, start: q(base.clips.find((b) => b.id === c.id)!.start + d, fps) } : c)) }), { history: false });
        start = origin.start + d;
        end = start + origin.duration;
      } else if (mode === 'move') {
        let raw = Math.max(0, origin.start + dt);
        let trackId = origin.trackId;
        const want = trackKindFor(origin.kind);
        for (const tr of base.tracks) {
          const el = lanes.get(tr.id);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (ev.clientY >= r.top && ev.clientY <= r.bottom) {
            if (tr.kind === want && !tr.locked) trackId = tr.id;
            break;
          }
        }
        if (snap) {
          const s = findSnap([raw, raw + origin.duration], points, thr);
          if (s) raw += s.delta;
        }
        const others = base.clips.filter((c) => c.trackId === trackId && c.id !== origin.id);
        start = q(freeSlot(others, q(Math.max(0, raw), fps), origin.duration), fps);
        end = start + origin.duration;
        commit((doc) => ({ ...doc, clips: doc.clips.map((c) => (c.id === origin.id ? { ...c, start, trackId } : c)) }), { history: false });
      } else if (mode === 'trim-l') {
        let ns = origin.start + dt;
        if (snap) {
          const s = findSnap([ns], points, thr);
          if (s) ns += s.delta;
        }
        start = clamp(q(ns, fps), limits.minStart, Math.max(limits.minStart, limits.maxStart));
        const patch = trimStartTo(origin, start, fps);
        commit((doc) => ({ ...doc, clips: doc.clips.map((c) => (c.id === origin.id ? { ...c, ...patch } : c)) }), { history: false });
      } else {
        let ne = originEnd + dt;
        if (snap) {
          const s = findSnap([ne], points, thr);
          if (s) ne += s.delta;
        }
        end = clamp(q(ne, fps), limits.minEnd, Math.max(limits.minEnd, limits.maxEnd));
        const duration = q(end - origin.start, fps);
        commit((doc) => ({ ...doc, clips: doc.clips.map((c) => (c.id === origin.id ? { ...c, duration } : c)) }), { history: false });
      }

      const fs = frameOf(start, fps);
      const fe = frameOf(end, fps);
      const guides = points.filter((p) => {
        const f = frameOf(p.time, fps);
        return (mode !== 'trim-r' && f === fs) || (mode !== 'trim-l' && f === fe);
      });
      setState({ drag: { clipId: origin.id, mode, guides, originStart: origin.start, originEnd } });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      endGesture();
      setState({ drag: null });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, []);

  /* ------------------------------------------------ derived overlays */
  const libGhost = libDrag ? dropTargetAt(libDrag.x, libDrag.y, libDrag.media) : null;
  const step = pickStep(pps, fps);
  const stepPx = step * pps;
  const firstTick = Math.max(0, Math.floor((view.x - 100) / stepPx));
  const lastTick = Math.min(Math.ceil(laneW / stepPx), Math.ceil((view.x + laneView + 100) / stepPx));
  const ticks: number[] = [];
  for (let i = firstTick; i <= lastTick; i++) ticks.push(i);

  const dragGuides = useMemo(() => {
    if (!drag) return [];
    const seen = new Map<number, SnapPoint>();
    for (const g of drag.guides) if (!seen.has(frameOf(g.time, fps))) seen.set(frameOf(g.time, fps), g);
    return [...seen.values()];
  }, [drag, fps]);

  const selEdges = useMemo(() => {
    if (!guidesOn || drag) return [];
    const out = new Set<number>();
    for (const c of doc.clips) {
      if (!selSet.has(c.id)) continue;
      out.add(c.start);
      out.add(clipEnd(c));
    }
    return [...out];
  }, [guidesOn, drag, doc.clips, selSet]);

  const openMarker = markerOpen ? doc.markers.find((m) => m.id === markerOpen) : null;

  return (
    <div className="flex h-full min-h-0 flex-col border-t border-line bg-well">
      <Toolbar compact={compact} />
      <div ref={scrollRef} data-timeline className={`thin-scroll relative min-h-0 flex-1 overflow-auto overscroll-contain ${exporting ? 'pointer-events-none opacity-60' : ''}`}>
        <div ref={contentRef} className="relative min-h-full" style={{ width: headerW + laneW }}>
          {/* ruler */}
          <div className="sticky top-0 z-[42] flex" style={{ height: RULER_H }}>
            <div className="sticky left-0 z-20 flex shrink-0 items-center border-b border-r border-line bg-panel px-2" style={{ width: headerW }}>
              <Timecode className="text-[11px] font-bold text-tape" />
            </div>
            <div
              data-ruler
              className="ruler relative flex-1 border-b border-line"
              style={{
                backgroundImage: `repeating-linear-gradient(90deg, var(--color-line-strong) 0 1px, transparent 1px ${(stepPx / 5).toFixed(3)}px)`,
                backgroundSize: '100% 6px',
                backgroundPosition: 'left bottom',
                backgroundRepeat: 'no-repeat',
              }}
              onPointerDown={(e) => {
                setMarkerOpen(null);
                scrub(e);
              }}
            >
              {ticks.map((i) => (
                <div key={i} className="pointer-events-none absolute inset-y-0 border-l border-faint pl-1 pt-0.5 font-mono text-[10px] leading-none text-muted" style={{ left: i * stepPx }}>
                  {tc(i * step, fps)}
                </div>
              ))}
              {doc.markers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-marker={m.id}
                  className="absolute bottom-0 z-[5] flex h-4 -translate-x-px items-center rounded-r-sm pl-1 pr-1.5 font-sans text-[10px] font-bold leading-none text-ink"
                  style={{ left: m.time * pps, background: m.color, maxWidth: 120 }}
                  title={`${m.label || 'Marker'} — ${tc(m.time, fps)}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    engine.pause();
                    engine.seek(m.time);
                    setMarkerOpen(markerOpen === m.id ? null : m.id);
                  }}
                >
                  <span className="truncate">{m.label || '⚑'}</span>
                </button>
              ))}
              {openMarker && (
                <div
                  className="absolute top-full z-30 mt-1 w-56 cursor-default rounded-lg border border-line-strong bg-panel p-2.5 shadow-xl"
                  style={{ left: clamp(openMarker.time * pps - 20, view.x + 4, Math.max(view.x + 4, view.x + laneView - 232)) }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <label className="label mb-1 block" htmlFor="marker-label">
                    Marker · {tc(openMarker.time, fps)}
                  </label>
                  <input
                    id="marker-label"
                    className="field h-8"
                    value={openMarker.label}
                    maxLength={40}
                    placeholder="Label"
                    onChange={(e) => patchMarker(openMarker.id, { label: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setMarkerOpen(null);
                    }}
                  />
                  <div className="mt-2 flex items-center gap-1.5">
                    {MARKER_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        aria-label={`Marker colour ${col}`}
                        aria-pressed={openMarker.color === col}
                        className={`h-6 w-6 rounded-full border-2 ${openMarker.color === col ? 'border-fg' : 'border-transparent'}`}
                        style={{ background: col }}
                        onClick={() => patchMarker(openMarker.id, { color: col })}
                      />
                    ))}
                    <button
                      type="button"
                      className="ml-auto flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold text-miss hover:bg-miss/15"
                      onClick={() => {
                        removeMarker(openMarker.id);
                        setMarkerOpen(null);
                      }}
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  </div>
                </div>
              )}
              <Playhead pps={pps} offset={0} head />
            </div>
          </div>

          {/* alignment lane: every place edges line up across tracks, and every near miss */}
          <div className="sticky z-[41] flex" style={{ top: RULER_H, height: ALIGN_H }}>
            <div className="sticky left-0 z-20 flex shrink-0 items-center gap-1 border-b border-r border-line bg-panel px-2" style={{ width: headerW }}>
              <span className="h-1.5 w-1.5 rotate-45 bg-align" />
              <span className="font-mono text-[9px] font-bold tracking-widest text-muted">ALIGN</span>
            </div>
            <div data-align-lane className="relative flex-1 border-b border-line bg-ink" onPointerDown={scrub}>
              {guidesOn &&
                analysis.aligned.map((g) => (
                  <div
                    key={g.frame}
                    data-aligned={g.frame}
                    className="pointer-events-none absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-align"
                    style={{ left: g.time * pps }}
                    title={`Aligned at ${tc(g.time, fps)}: ${g.edges.map((e) => `${e.name} ${e.which}`).join(', ')}`}
                  />
                ))}
              {guidesOn &&
                analysis.near.map((n) => {
                  const from = Math.min(n.a.time, n.b.time);
                  const w = Math.abs(n.a.time - n.b.time) * pps;
                  return (
                    <button
                      key={n.key}
                      type="button"
                      data-near={n.key}
                      className="absolute inset-y-0 flex items-center"
                      style={{ left: from * pps - 2, minWidth: 28 }}
                      title={`${n.a.name} ${n.a.which} is ${Math.abs(n.delta)}f ${n.delta < 0 ? 'before' : 'after'} ${n.b.name} ${n.b.which}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => {
                        engine.pause();
                        engine.seek(n.b.time);
                        setState({ selection: [n.a.clipId], rightTab: 'align' });
                      }}
                    >
                      <span className="h-2.5 rounded-sm border-x-2 border-miss bg-miss/40" style={{ width: Math.max(4, w + 4) }} />
                      <span className="ml-1 rounded-sm bg-miss px-1 font-mono text-[9px] font-bold leading-[13px] text-ink">{Math.abs(n.delta)}f</span>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* tracks */}
          {rows.map(({ tr, h }) => {
            const clips = doc.clips.filter((c) => c.trackId === tr.id);
            return (
              <div key={tr.id} className="flex" style={{ height: h }}>
                <TrackHeader tr={tr} h={h} w={headerW} compact={compact} clipCount={clips.length} />
                <div
                  ref={(el) => {
                    if (el) lanes.set(tr.id, el);
                    else lanes.delete(tr.id);
                  }}
                  className={`lane flex-1 ${tr.hidden ? 'opacity-45' : ''}`}
                  data-kind={tr.kind}
                  data-track={tr.id}
                  data-locked={tr.locked}
                  onPointerDown={(e) => {
                    pointerType.current = e.pointerType;
                    if (e.target !== e.currentTarget || e.pointerType === 'touch') return;
                    setMarkerOpen(null);
                    setState({ selection: [] });
                    scrub(e);
                  }}
                  onClick={(e) => {
                    if (e.target !== e.currentTarget || pointerType.current !== 'touch') return;
                    setState({ selection: [] });
                    engine.pause();
                    engine.seek(q(Math.max(0, timeAtClientX(e.clientX)), fps));
                  }}
                >
                  {guidesOn &&
                    analysis.gaps
                      .filter((g) => g.trackId === tr.id && (g.micro || (g.to - g.from) * pps >= 46))
                      .map((g) => (
                        <div
                          key={g.key}
                          data-gap={g.micro ? 'micro' : 'gap'}
                          className={`pointer-events-none absolute inset-y-2 flex items-center justify-center rounded ${g.micro ? 'bg-miss/50 ring-1 ring-miss' : 'gap-box'}`}
                          style={{ left: g.from * pps, width: Math.max(g.micro ? 3 : 0, (g.to - g.from) * pps) }}
                        >
                          <span className={`whitespace-nowrap font-mono text-[10px] ${g.micro ? 'absolute -top-1.5 left-full ml-1 rounded-sm bg-miss px-1 font-bold text-ink' : 'text-muted'}`}>
                            {g.micro ? `${g.frames}f gap` : span(g.to - g.from, fps)}
                          </span>
                        </div>
                      ))}
                  {clips.map((c) => (
                    <ClipView
                      key={c.id}
                      clip={c}
                      pps={pps}
                      fps={fps}
                      selected={selSet.has(c.id)}
                      live={liveSet.has(c.id)}
                      dragging={drag?.clipId === c.id}
                      locked={tr.locked}
                      media={c.mediaId != null ? mediaById.get(c.mediaId) : undefined}
                      h={h}
                      winL={winL}
                      winR={winR}
                      onDown={onClipDown}
                    />
                  ))}
                  {libGhost && libGhost.trackId === tr.id && (
                    <div
                      className="pointer-events-none absolute inset-y-1 z-20 rounded-md border-2 border-dashed border-tape bg-tape/20"
                      style={{ left: libGhost.start * pps, width: libGhost.duration * pps }}
                    >
                      <span className="absolute left-1.5 top-1 font-mono text-[10px] font-bold text-tape">{tc(libGhost.start, fps)}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* overlays */}
          {selEdges.map((t) => (
            <div key={`s${t}`} className="pointer-events-none absolute bottom-0 top-0 z-[32] border-l border-dashed border-tape/60" style={{ left: headerW + t * pps }} />
          ))}
          {dragGuides.map((g) => (
            <div key={`g${g.time}`} data-guide className="pointer-events-none absolute bottom-0 top-0 z-[33]" style={{ left: headerW + g.time * pps }}>
              <div className="absolute inset-y-0 -left-px w-0.5 bg-align shadow-[0_0_10px_var(--color-align)]" />
              <div className="absolute left-1.5 whitespace-nowrap rounded-sm bg-align px-1 font-mono text-[10px] font-bold leading-[15px] text-ink" style={{ top: view.y + TOP + 3 }}>
                {tc(g.time, fps)}
              </div>
            </div>
          ))}
          <Playhead pps={pps} offset={headerW} />
          {drag && <DragHud drag={drag} doc={doc} fps={fps} pps={pps} offset={headerW} rows={rows} view={view} />}
        </div>
      </div>
    </div>
  );
}
