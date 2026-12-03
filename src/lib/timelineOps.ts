import type { Clip, TimelineDoc } from './types';
import { frameOf } from './time';

export const EPS = 1e-6;
export const clipEnd = (c: Clip) => c.start + c.duration;
export const docDuration = (doc: TimelineDoc) => doc.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);

/** True when [start, start+dur) touches nothing in `others`. */
export function isFree(others: Clip[], start: number, dur: number): boolean {
  return !others.some((o) => o.start < start + dur - EPS && clipEnd(o) > start + EPS);
}

/** Nearest start time to `start` where a clip of length `dur` fits without overlapping `others`. */
export function freeSlot(others: Clip[], start: number, dur: number): number {
  const sorted = [...others].sort((a, b) => a.start - b.start);
  let best = 0;
  let bestDist = Infinity;
  let cursor = 0;
  const consider = (gs: number, ge: number) => {
    if (ge - gs + EPS < dur) return;
    const s = Math.min(Math.max(start, gs), ge - dur);
    const d = Math.abs(s - start);
    if (d < bestDist - EPS) {
      bestDist = d;
      best = s;
    }
  };
  for (const c of sorted) {
    if (c.start > cursor + EPS) consider(cursor, c.start);
    cursor = Math.max(cursor, clipEnd(c));
  }
  consider(cursor, Infinity);
  return Math.max(0, best);
}

export function neighbours(doc: TimelineDoc, clip: Clip, ignore?: Set<string>): { prev: Clip | null; next: Clip | null } {
  let prev: Clip | null = null;
  let next: Clip | null = null;
  for (const c of doc.clips) {
    if (c.trackId !== clip.trackId || c.id === clip.id || ignore?.has(c.id)) continue;
    if (clipEnd(c) <= clip.start + EPS) {
      if (!prev || clipEnd(c) > clipEnd(prev)) prev = c;
    } else if (c.start >= clipEnd(clip) - EPS) {
      if (!next || c.start < next.start) next = c;
    }
  }
  return { prev, next };
}

/** How far a group of clips can shift together before hitting unselected neighbours or zero. */
export function groupBounds(doc: TimelineDoc, ids: Set<string>): [number, number] {
  let minD = -Infinity;
  let maxD = Infinity;
  for (const g of doc.clips) {
    if (!ids.has(g.id)) continue;
    const { prev, next } = neighbours(doc, g, ids);
    minD = Math.max(minD, (prev ? clipEnd(prev) : 0) - g.start);
    if (next) maxD = Math.min(maxD, next.start - clipEnd(g));
  }
  return [minD, maxD];
}

export interface SnapPoint {
  time: number;
  kind: 'start' | 'end' | 'playhead' | 'marker' | 'origin';
  label: string;
  clipId?: string;
  trackId?: string;
}

export function snapPoints(doc: TimelineDoc, exclude: Set<string>, playhead: number | null): SnapPoint[] {
  const pts: SnapPoint[] = [{ time: 0, kind: 'origin', label: 'Timeline start' }];
  if (playhead != null) pts.push({ time: playhead, kind: 'playhead', label: 'Playhead' });
  for (const m of doc.markers) pts.push({ time: m.time, kind: 'marker', label: m.label ? `Marker “${m.label}”` : 'Marker' });
  for (const c of doc.clips) {
    if (exclude.has(c.id)) continue;
    pts.push({ time: c.start, kind: 'start', label: `${c.name} · start`, clipId: c.id, trackId: c.trackId });
    pts.push({ time: clipEnd(c), kind: 'end', label: `${c.name} · end`, clipId: c.id, trackId: c.trackId });
  }
  return pts;
}

export function findSnap(edges: number[], pts: SnapPoint[], threshold: number): { delta: number; point: SnapPoint } | null {
  let best: { delta: number; point: SnapPoint } | null = null;
  for (const e of edges) {
    for (const p of pts) {
      const d = p.time - e;
      if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.delta))) best = { delta: d, point: p };
    }
  }
  return best;
}

/* ------------------------------------------------------------------ alignment analysis */

export interface Edge {
  clipId: string;
  trackId: string;
  which: 'start' | 'end';
  time: number;
  frame: number;
  /** frame of the same clip's opposite edge */
  otherFrame: number;
  name: string;
  duration: number;
}
export interface AlignedGroup {
  frame: number;
  time: number;
  edges: Edge[];
}
export interface NearMiss {
  key: string;
  /** the edge that should move */
  a: Edge;
  /** the edge it almost lines up with */
  b: Edge;
  /** a.frame - b.frame: negative = early, positive = late */
  delta: number;
}
export interface Gap {
  key: string;
  trackId: string;
  from: number;
  to: number;
  frames: number;
  micro: boolean;
  leading: boolean;
  afterId: string;
}
export interface Analysis {
  aligned: AlignedGroup[];
  near: NearMiss[];
  gaps: Gap[];
  window: number;
}

export function analyze(doc: TimelineDoc, fps: number, selection: string[]): Analysis {
  const window = Math.max(2, Math.round(fps * 0.2));
  const edges: Edge[] = [];
  for (const c of doc.clips) {
    const shared = { clipId: c.id, trackId: c.trackId, name: c.name, duration: c.duration };
    const fs = frameOf(c.start, fps);
    const fe = frameOf(clipEnd(c), fps);
    edges.push({ ...shared, which: 'start', time: c.start, frame: fs, otherFrame: fe });
    edges.push({ ...shared, which: 'end', time: clipEnd(c), frame: fe, otherFrame: fs });
  }
  edges.sort((a, b) => a.frame - b.frame);

  const byFrame = new Map<number, Edge[]>();
  for (const e of edges) {
    const list = byFrame.get(e.frame);
    if (list) list.push(e);
    else byFrame.set(e.frame, [e]);
  }
  const aligned: AlignedGroup[] = [];
  for (const [frame, list] of byFrame) {
    if (new Set(list.map((e) => e.trackId)).size >= 2) aligned.push({ frame, time: frame / fps, edges: list });
  }

  const sel = new Set(selection);
  const seen = new Set<string>();
  const near: NearMiss[] = [];
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const d = edges[j].frame - edges[i].frame;
      if (d > window) break;
      if (d === 0) continue;
      const e1 = edges[i];
      const e2 = edges[j];
      if (e1.trackId === e2.trackId || e1.clipId === e2.clipId) continue;
      // A very short clip that already sits exactly on the other edge is aligned, not a miss.
      if (e1.otherFrame === e2.frame || e2.otherFrame === e1.frame) continue;
      const s1 = sel.has(e1.clipId);
      const s2 = sel.has(e2.clipId);
      const n1 = byFrame.get(e1.frame)!.length;
      const n2 = byFrame.get(e2.frame)!.length;
      // The edge to fix: the selected one, else the one standing alone, else the shorter clip.
      let second: boolean;
      if (s1 !== s2) second = s2;
      else if (n1 !== n2) second = n2 < n1;
      else second = e2.duration < e1.duration;
      const a = second ? e2 : e1;
      const b = second ? e1 : e2;
      const key = `${a.clipId}:${a.which}>${b.frame}`;
      if (seen.has(key)) continue;
      seen.add(key);
      near.push({ key, a, b, delta: a.frame - b.frame });
    }
  }
  near.sort((x, y) => Math.abs(x.delta) - Math.abs(y.delta) || x.b.frame - y.b.frame);

  const gaps: Gap[] = [];
  for (const tr of doc.tracks) {
    const list = doc.clips.filter((c) => c.trackId === tr.id).sort((a, b) => a.start - b.start);
    let cursor = 0;
    list.forEach((c, i) => {
      const frames = frameOf(c.start, fps) - frameOf(cursor, fps);
      if (frames > 0) {
        gaps.push({
          key: `${tr.id}:${c.id}`,
          trackId: tr.id,
          from: cursor,
          to: c.start,
          frames,
          micro: i > 0 && frames <= window,
          leading: i === 0,
          afterId: c.id,
        });
      }
      cursor = Math.max(cursor, clipEnd(c));
    });
  }

  return { aligned, near: near.slice(0, 40), gaps, window };
}
