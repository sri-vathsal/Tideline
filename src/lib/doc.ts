import type { Clip, ClipKind, Marker, TextProps, TimelineDoc, Track, TrackKind } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10);

export const DEFAULT_TEXT: TextProps = {
  content: 'Title',
  font: 'Instrument Sans',
  size: 96,
  weight: 700,
  color: '#ffffff',
  align: 'center',
  bg: '',
  shadow: true,
  uppercase: false,
  spacing: 0,
  anim: 'none',
};

export const trackKindFor = (k: ClipKind | 'video' | 'image' | 'audio'): TrackKind => (k === 'audio' ? 'audio' : 'video');

type ClipSeed = Partial<Omit<Clip, 'text'>> &
  Pick<Clip, 'kind' | 'trackId' | 'start' | 'duration'> & { text?: Partial<TextProps> | null };

const n = (v: unknown, d: number) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : d;
};

export function makeClip(p: ClipSeed): Clip {
  return {
    id: p.id || uid(),
    trackId: p.trackId,
    kind: p.kind,
    mediaId: p.mediaId ?? null,
    name: p.name || 'Clip',
    start: Math.max(0, n(p.start, 0)),
    duration: Math.max(0.01, n(p.duration, 1)),
    in: Math.max(0, n(p.in, 0)),
    speed: Math.min(8, Math.max(0.1, n(p.speed, 1))),
    volume: Math.max(0, n(p.volume, 1)),
    muted: !!p.muted,
    opacity: Math.min(1, Math.max(0, n(p.opacity, 1))),
    fadeIn: Math.max(0, n(p.fadeIn, 0)),
    fadeOut: Math.max(0, n(p.fadeOut, 0)),
    x: n(p.x, 0),
    y: n(p.y, 0),
    scale: Math.max(0.01, n(p.scale, 1)),
    rotation: n(p.rotation, 0),
    fit: p.fit === 'cover' ? 'cover' : 'contain',
    flip: !!p.flip,
    blend: p.blend || 'source-over',
    motion: p.motion || 'none',
    brightness: n(p.brightness, 1),
    contrast: n(p.contrast, 1),
    saturation: n(p.saturation, 1),
    hue: n(p.hue, 0),
    blur: Math.max(0, n(p.blur, 0)),
    sepia: Math.max(0, n(p.sepia, 0)),
    look: p.look || 'none',
    color: p.color || '#000000',
    text: p.kind === 'text' ? { ...DEFAULT_TEXT, ...(p.text || {}) } : null,
  };
}

export function makeTrack(kind: TrackKind, name: string): Track {
  return { id: uid(), name, kind, muted: false, locked: false, hidden: false };
}

export function defaultTracks(): Track[] {
  return [
    makeTrack('video', 'Titles'),
    makeTrack('video', 'Overlay'),
    makeTrack('video', 'Main'),
    makeTrack('audio', 'Music'),
    makeTrack('audio', 'SFX'),
  ];
}

export function emptyDoc(): TimelineDoc {
  return { tracks: defaultTracks(), clips: [], markers: [] };
}

/** Accepts whatever came back from the database and returns a safe, fully-populated document. */
export function normalizeDoc(raw: unknown): TimelineDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawTracks = Array.isArray(r.tracks) ? (r.tracks as Record<string, unknown>[]) : [];
  let tracks: Track[] = rawTracks
    .filter((t) => t && typeof t === 'object')
    .map((t, i) => ({
      id: String(t.id || uid()),
      name: String(t.name || `Track ${i + 1}`),
      kind: t.kind === 'audio' ? 'audio' : 'video',
      muted: !!t.muted,
      locked: !!t.locked,
      hidden: !!t.hidden,
    }));
  if (!tracks.length) tracks = defaultTracks();
  const ids = new Set(tracks.map((t) => t.id));
  const kinds: ClipKind[] = ['video', 'image', 'audio', 'text', 'solid'];
  const clips: Clip[] = (Array.isArray(r.clips) ? (r.clips as ClipSeed[]) : [])
    .filter((c) => c && typeof c === 'object' && ids.has(String(c.trackId)) && kinds.includes(c.kind))
    .map((c) => makeClip({ ...c, trackId: String(c.trackId) }));
  const markers: Marker[] = (Array.isArray(r.markers) ? (r.markers as Record<string, unknown>[]) : [])
    .filter((m) => m && typeof m === 'object')
    .map((m) => ({
      id: String(m.id || uid()),
      time: Math.max(0, n(m.time, 0)),
      label: String(m.label || ''),
      color: String(m.color || '#ffc92e'),
    }));
  return { tracks, clips, markers };
}
