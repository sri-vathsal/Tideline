import { engine } from './engine';
import { commit, getState, setState, type Toast } from './store';
import { makeClip, makeTrack, trackKindFor, uid } from './doc';
import { EPS, clipEnd, freeSlot, groupBounds, isFree, neighbours } from './timelineOps';
import { clamp, q, qCeil, qFloor, tc } from './time';
import type { Clip, Marker, MediaItem, TextProps, TimelineDoc, Track, TrackKind } from './types';
import type { TextPreset } from './presets';

let toastId = 0;
let toastTimer = 0;
export function notify(msg: string, tone: Toast['tone'] = 'info') {
  const id = ++toastId;
  setState({ toast: { id, msg, tone } });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (getState().toast?.id === id) setState({ toast: null });
  }, 2800);
}

const fpsNow = () => getState().project?.fps ?? 30;
const hasSource = (c: Clip) => c.kind === 'video' || c.kind === 'audio';
const trackOf = (doc: TimelineDoc, c: Clip) => doc.tracks.find((t) => t.id === c.trackId);

export function mediaClipDuration(m: MediaItem, fps: number) {
  const d = m.kind === 'image' ? 4 : m.duration > 0 ? m.duration : 5;
  return Math.max(1 / fps, qFloor(d, fps));
}

/* ------------------------------------------------------------------ adding things */

function withTrack(doc: TimelineDoc, kind: TrackKind): { doc: TimelineDoc; track: Track } {
  const count = doc.tracks.filter((t) => t.kind === kind).length + 1;
  const track = makeTrack(kind, `${kind === 'video' ? 'Video' : 'Audio'} ${count}`);
  const tracks = kind === 'video' ? [track, ...doc.tracks] : [...doc.tracks, track];
  return { doc: { ...doc, tracks }, track };
}

function place(doc: TimelineDoc, kind: TrackKind, start: number, duration: number, topDown: boolean) {
  let cands = doc.tracks.filter((t) => t.kind === kind && !t.locked);
  if (!cands.length) {
    const made = withTrack(doc, kind);
    doc = made.doc;
    cands = [made.track];
  }
  const order = topDown ? cands : [...cands].reverse();
  const free = order.find((t) => isFree(doc.clips.filter((c) => c.trackId === t.id), start, duration));
  return { doc, trackId: (free ?? order[0]).id };
}

export function addMediaClip(media: MediaItem, target?: { trackId: string; start: number }) {
  const fps = fpsNow();
  const duration = mediaClipDuration(media, fps);
  let doc = getState().doc;
  let trackId = target?.trackId;
  let start = q(target?.start ?? engine.time, fps);
  if (!trackId) {
    const kind = trackKindFor(media.kind);
    const placed = place(doc, kind, start, duration, kind === 'audio');
    doc = placed.doc;
    trackId = placed.trackId;
  }
  start = q(freeSlot(doc.clips.filter((c) => c.trackId === trackId), start, duration), fps);
  const clip = makeClip({ kind: media.kind, trackId, start, duration, mediaId: media.id, name: media.name });
  commit({ ...doc, clips: [...doc.clips, clip] });
  setState({ selection: [clip.id] });
  return clip;
}

export function addTextClip(preset: TextPreset) {
  const fps = fpsNow();
  const duration = preset.duration ?? 4;
  const at = q(engine.time, fps);
  const placed = place(getState().doc, 'video', at, duration, true);
  const start = q(freeSlot(placed.doc.clips.filter((c) => c.trackId === placed.trackId), at, duration), fps);
  const clip = makeClip({
    kind: 'text',
    trackId: placed.trackId,
    start,
    duration,
    name: preset.label,
    x: preset.x ?? 0,
    y: preset.y ?? 0,
    text: preset.text,
  });
  commit({ ...placed.doc, clips: [...placed.doc.clips, clip] });
  setState({ selection: [clip.id], rightTab: 'inspect' });
}

export function addSolidClip(label: string, color: string) {
  const fps = fpsNow();
  const at = q(engine.time, fps);
  const placed = place(getState().doc, 'video', at, 4, false);
  const start = q(freeSlot(placed.doc.clips.filter((c) => c.trackId === placed.trackId), at, 4), fps);
  const clip = makeClip({ kind: 'solid', trackId: placed.trackId, start, duration: 4, name: `${label} matte`, color });
  commit({ ...placed.doc, clips: [...placed.doc.clips, clip] });
  setState({ selection: [clip.id], rightTab: 'inspect' });
}

/* ------------------------------------------------------------------ clip edits */

export function patchClips(ids: string[], patch: Partial<Clip> | ((c: Clip) => Partial<Clip>), key?: string) {
  const set = new Set(ids);
  commit(
    (d) => ({
      ...d,
      clips: d.clips.map((c) => (set.has(c.id) ? { ...c, ...(typeof patch === 'function' ? patch(c) : patch) } : c)),
    }),
    { key },
  );
}

export function patchText(id: string, patch: Partial<TextProps>, key?: string) {
  patchClips([id], (c) => (c.text ? { text: { ...c.text, ...patch } } : {}), key);
}

/** Clips the edit commands should act on: the selection, or whatever sits under the playhead. */
function targets(time: number): Clip[] {
  const { doc, selection } = getState();
  const locked = new Set(doc.tracks.filter((t) => t.locked).map((t) => t.id));
  const pool = selection.length ? doc.clips.filter((c) => selection.includes(c.id)) : doc.clips;
  return pool.filter((c) => !locked.has(c.trackId) && time > c.start + EPS && time < clipEnd(c) - EPS);
}

export function splitAtPlayhead() {
  const fps = fpsNow();
  const t = q(engine.time, fps);
  const hit = targets(t);
  if (!hit.length) {
    notify('Move the playhead over a clip to split it', 'warn');
    return;
  }
  const ids = new Set(hit.map((c) => c.id));
  const made: string[] = [];
  commit((d) => ({
    ...d,
    clips: d.clips.flatMap((c) => {
      if (!ids.has(c.id)) return [c];
      const right: Clip = {
        ...c,
        id: uid(),
        start: t,
        duration: q(clipEnd(c) - t, fps),
        in: hasSource(c) ? c.in + (t - c.start) * c.speed : c.in,
        fadeIn: 0,
        text: c.text ? { ...c.text } : null,
      };
      made.push(right.id);
      return [{ ...c, duration: q(t - c.start, fps), fadeOut: 0 }, right];
    }),
  }));
  setState({ selection: made });
  notify(`Split ${hit.length === 1 ? '1 clip' : `${hit.length} clips`} at ${tc(t, fps)}`, 'ok');
}

export function deleteSelected(ripple = false) {
  const { doc, selection } = getState();
  if (!selection.length) return;
  const locked = new Set(doc.tracks.filter((t) => t.locked).map((t) => t.id));
  const gone = doc.clips.filter((c) => selection.includes(c.id) && !locked.has(c.trackId));
  if (!gone.length) {
    notify('Those clips are on locked tracks', 'warn');
    return;
  }
  const ids = new Set(gone.map((c) => c.id));
  const fps = fpsNow();
  commit((d) => ({
    ...d,
    clips: d.clips
      .filter((c) => !ids.has(c.id))
      .map((c) => {
        if (!ripple) return c;
        const shift = gone
          .filter((g) => g.trackId === c.trackId && g.start < c.start)
          .reduce((sum, g) => sum + g.duration, 0);
        return shift ? { ...c, start: q(Math.max(0, c.start - shift), fps) } : c;
      }),
  }));
  setState({ selection: [] });
}

export function duplicateSelected() {
  const { doc, selection } = getState();
  const fps = fpsNow();
  const src = doc.clips.filter((c) => selection.includes(c.id)).sort((a, b) => a.start - b.start);
  if (!src.length) return;
  let clips = doc.clips;
  const made: string[] = [];
  for (const c of src) {
    const start = q(freeSlot(clips.filter((o) => o.trackId === c.trackId), clipEnd(c), c.duration), fps);
    const copy: Clip = { ...c, id: uid(), start, text: c.text ? { ...c.text } : null };
    clips = [...clips, copy];
    made.push(copy.id);
  }
  commit({ ...doc, clips });
  setState({ selection: made });
}

export function nudgeSelected(frames: number) {
  const { doc, selection } = getState();
  if (!selection.length) return;
  const fps = fpsNow();
  const ids = new Set(selection);
  const [minD, maxD] = groupBounds(doc, ids);
  const d = clamp(frames / fps, minD, maxD);
  if (Math.abs(d) < EPS) {
    notify('No room to nudge', 'warn');
    return;
  }
  commit((x) => ({ ...x, clips: x.clips.map((c) => (ids.has(c.id) ? { ...c, start: q(c.start + d, fps) } : c)) }), {
    key: 'nudge',
  });
}

/** Bounds for trimming a clip's edges in place. */
export function trimLimits(doc: TimelineDoc, c: Clip, media: MediaItem | undefined, fps: number) {
  const { prev, next } = neighbours(doc, c);
  const src = hasSource(c);
  const minStart = qCeil(Math.max(prev ? clipEnd(prev) : 0, src ? c.start - c.in / c.speed : 0, 0), fps);
  const maxStart = clipEnd(c) - 1 / fps;
  const srcEnd = src && media && media.duration > 0 ? c.start + (media.duration - c.in) / c.speed : Infinity;
  const maxEnd = Math.min(next ? next.start : Infinity, srcEnd === Infinity ? Infinity : qFloor(srcEnd, fps));
  const minEnd = c.start + 1 / fps;
  return { minStart, maxStart, minEnd, maxEnd };
}

export function trimStartTo(c: Clip, to: number, fps: number): Partial<Clip> {
  return {
    start: to,
    in: hasSource(c) ? Math.max(0, c.in + (to - c.start) * c.speed) : c.in,
    duration: q(clipEnd(c) - to, fps),
  };
}

export function alignEdge(clipId: string, which: 'start' | 'end', toTime: number, mode: 'move' | 'trim'): boolean {
  const { doc, mediaById } = getState();
  const fps = fpsNow();
  const c = doc.clips.find((x) => x.id === clipId);
  if (!c) return false;
  if (trackOf(doc, c)?.locked) {
    notify('That track is locked', 'warn');
    return false;
  }
  const to = q(toTime, fps);
  if (mode === 'move') {
    const start = which === 'start' ? to : to - c.duration;
    const others = doc.clips.filter((x) => x.trackId === c.trackId && x.id !== c.id);
    if (start < -EPS || !isFree(others, start, c.duration)) {
      notify('No room to move it there — try Trim instead', 'warn');
      return false;
    }
    patchClips([c.id], { start: q(Math.max(0, start), fps) });
  } else {
    const lim = trimLimits(doc, c, c.mediaId != null ? mediaById.get(c.mediaId) : undefined, fps);
    if (which === 'start') {
      if (to < lim.minStart - EPS || to > lim.maxStart + EPS) {
        notify('Can’t trim that far — try Move instead', 'warn');
        return false;
      }
      patchClips([c.id], trimStartTo(c, to, fps));
    } else {
      if (to > lim.maxEnd + EPS || to < lim.minEnd - EPS) {
        notify('Can’t trim that far — try Move instead', 'warn');
        return false;
      }
      patchClips([c.id], { duration: q(to - c.start, fps) });
    }
  }
  notify(`Aligned at ${tc(to, fps)}`, 'ok');
  return true;
}

export function trimSelectedToPlayhead(which: 'start' | 'end') {
  const fps = fpsNow();
  const t = q(engine.time, fps);
  const hit = targets(t);
  if (!hit.length) {
    notify('Move the playhead inside a clip first', 'warn');
    return;
  }
  const ids = new Set(hit.map((c) => c.id));
  commit((d) => ({
    ...d,
    clips: d.clips.map((c) => {
      if (!ids.has(c.id)) return c;
      return which === 'start' ? { ...c, ...trimStartTo(c, t, fps) } : { ...c, duration: q(t - c.start, fps) };
    }),
  }));
}

export function closeGapBefore(clipId: string) {
  const { doc } = getState();
  const c = doc.clips.find((x) => x.id === clipId);
  if (!c) return;
  const { prev } = neighbours(doc, c);
  alignEdge(clipId, 'start', prev ? clipEnd(prev) : 0, 'move');
}

export function alignSelection(which: 'start' | 'end') {
  const { doc, selection } = getState();
  const fps = fpsNow();
  const sel = doc.clips.filter((c) => selection.includes(c.id));
  if (sel.length < 2) return;
  const target = which === 'start' ? Math.min(...sel.map((c) => c.start)) : Math.max(...sel.map(clipEnd));
  let moved = 0;
  let blocked = 0;
  let clips = doc.clips;
  for (const c of sel) {
    const start = q(which === 'start' ? target : target - c.duration, fps);
    if (Math.abs(start - c.start) < EPS) continue;
    const others = clips.filter((o) => o.trackId === c.trackId && o.id !== c.id);
    if (start < -EPS || !isFree(others, start, c.duration)) {
      blocked++;
      continue;
    }
    clips = clips.map((o) => (o.id === c.id ? { ...o, start } : o));
    moved++;
  }
  if (moved) commit({ ...doc, clips });
  if (blocked) notify(`${blocked} clip${blocked > 1 ? 's' : ''} had no room to move`, 'warn');
  else if (moved) notify(`Aligned ${which}s at ${tc(target, fps)}`, 'ok');
  else notify('Already aligned', 'ok');
}

export function setClipSpeed(id: string, speed: number) {
  const { doc } = getState();
  const fps = fpsNow();
  const c = doc.clips.find((x) => x.id === id);
  if (!c) return;
  const s = clamp(speed, 0.25, 4);
  const { next } = neighbours(doc, c);
  const wanted = Math.max(1 / fps, q((c.duration * c.speed) / s, fps));
  const duration = next ? Math.min(wanted, q(next.start - c.start, fps)) : wanted;
  patchClips([id], { speed: s, duration }, `speed:${id}`);
}

export function setClipStart(id: string, start: number) {
  const { doc } = getState();
  const fps = fpsNow();
  const c = doc.clips.find((x) => x.id === id);
  if (!c) return;
  const others = doc.clips.filter((x) => x.trackId === c.trackId && x.id !== c.id);
  const s = q(freeSlot(others, q(Math.max(0, start), fps), c.duration), fps);
  patchClips([id], { start: s }, `start:${id}`);
}

export function setClipDuration(id: string, duration: number) {
  const { doc, mediaById } = getState();
  const fps = fpsNow();
  const c = doc.clips.find((x) => x.id === id);
  if (!c) return;
  const lim = trimLimits(doc, c, c.mediaId != null ? mediaById.get(c.mediaId) : undefined, fps);
  const end = clamp(q(c.start + duration, fps), lim.minEnd, Math.max(lim.minEnd, lim.maxEnd));
  patchClips([id], { duration: q(end - c.start, fps) }, `dur:${id}`);
}

/* ------------------------------------------------------------------ tracks + markers */

export function addTrack(kind: TrackKind) {
  commit((d) => withTrack(d, kind).doc);
}

export function removeTrack(id: string) {
  const { doc } = getState();
  const tr = doc.tracks.find((t) => t.id === id);
  if (!tr) return;
  if (doc.tracks.filter((t) => t.kind === tr.kind).length <= 1) {
    notify(`Keep at least one ${tr.kind} track`, 'warn');
    return;
  }
  commit({ ...doc, tracks: doc.tracks.filter((t) => t.id !== id), clips: doc.clips.filter((c) => c.trackId !== id) });
  setState({ selection: [] });
}

export function patchTrack(id: string, patch: Partial<Track>) {
  commit((d) => ({ ...d, tracks: d.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
}

export function addMarker() {
  const fps = fpsNow();
  const time = q(engine.time, fps);
  const { doc } = getState();
  if (doc.markers.some((m) => Math.abs(m.time - time) < 0.5 / fps)) {
    notify('There is already a marker here', 'warn');
    return;
  }
  const marker: Marker = { id: uid(), time, label: `Marker ${doc.markers.length + 1}`, color: '#ffc92e' };
  commit({ ...doc, markers: [...doc.markers, marker].sort((a, b) => a.time - b.time) });
  notify(`Marker added at ${tc(time, fps)}`, 'ok');
}

export function patchMarker(id: string, patch: Partial<Marker>) {
  commit((d) => ({ ...d, markers: d.markers.map((m) => (m.id === id ? { ...m, ...patch } : m)) }), { key: `marker:${id}` });
}

export function removeMarker(id: string) {
  commit((d) => ({ ...d, markers: d.markers.filter((m) => m.id !== id) }));
}

export function selectAll() {
  setState({ selection: getState().doc.clips.map((c) => c.id) });
}
