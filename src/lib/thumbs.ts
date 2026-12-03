import { useEffect, useSyncExternalStore } from 'react';
import type { MediaItem } from './types';

/* Filmstrips (video) and waveforms (audio) for timeline clips, built lazily and cached per media item. */

export interface Strip {
  frames: { t: number; url: string }[];
  done: boolean;
}
export interface Wave {
  peaks: Float32Array | null;
  duration: number;
  state: 'loading' | 'ready' | 'error';
}

const strips = new Map<number, Strip>();
const waves = new Map<number, Wave>();
const subs = new Set<() => void>();
let version = 0;
const bump = () => {
  version++;
  subs.forEach((s) => s());
};
const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
};
const getVersion = () => version;

function once(el: HTMLMediaElement, event: string, timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      el.removeEventListener(event, onOk);
      el.removeEventListener('error', onErr);
      if (ok) resolve();
      else reject(new Error('media failed'));
    };
    const onOk = () => done(true);
    const onErr = () => done(false);
    const timer = setTimeout(() => done(false), timeout);
    el.addEventListener(event, onOk);
    el.addEventListener('error', onErr);
  });
}

const queue: MediaItem[] = [];
let busy = false;

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const m = queue.shift()!;
    await buildStrip(m);
  }
  busy = false;
}

async function buildStrip(m: MediaItem) {
  const strip = strips.get(m.id)!;
  const v = document.createElement('video');
  v.crossOrigin = 'anonymous';
  v.muted = true;
  v.preload = 'auto';
  v.setAttribute('playsinline', '');
  v.src = m.url;
  try {
    if (v.readyState < 2) await once(v, 'loadeddata', 15000);
    const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : m.duration || 1;
    const count = Math.min(16, Math.max(4, Math.round(d / 1.2)));
    const cw = 128;
    const ch = Math.max(8, Math.round((cw * (v.videoHeight || 9)) / (v.videoWidth || 16)));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    for (let i = 0; i < count; i++) {
      const t = Math.min(Math.max(0, d - 0.05), ((i + 0.5) * d) / count);
      v.currentTime = t;
      await once(v, 'seeked', 8000);
      ctx.drawImage(v, 0, 0, cw, ch);
      strip.frames.push({ t, url: canvas.toDataURL('image/jpeg', 0.55) });
      bump();
    }
  } catch {
    /* undecodable here: the clip just shows its flat colour */
  } finally {
    strip.done = true;
    v.removeAttribute('src');
    v.load();
    bump();
  }
}

export function useFilmstrip(media: MediaItem | null | undefined): Strip | null {
  useSyncExternalStore(subscribe, getVersion);
  const id = media?.kind === 'video' ? media.id : null;
  useEffect(() => {
    if (id == null || !media || strips.has(id)) return;
    strips.set(id, { frames: [], done: false });
    queue.push(media);
    pump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return id != null ? (strips.get(id) ?? null) : null;
}

let decoder: OfflineAudioContext | null = null;

async function buildWave(m: MediaItem) {
  const wave = waves.get(m.id)!;
  try {
    const res = await fetch(m.url);
    if (!res.ok) throw new Error('fetch failed');
    const buf = await res.arrayBuffer();
    const OAC: typeof OfflineAudioContext | undefined =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!OAC) throw new Error('no decoder');
    decoder = decoder || new OAC(1, 2, 44100);
    const audio = await decoder.decodeAudioData(buf);
    const data = audio.getChannelData(0);
    const buckets = Math.min(3000, Math.max(60, Math.ceil(audio.duration * 60)));
    const size = Math.max(1, Math.floor(data.length / buckets));
    const stride = Math.max(1, Math.floor(size / 64));
    const peaks = new Float32Array(buckets);
    let max = 0.001;
    for (let b = 0; b < buckets; b++) {
      let peak = 0;
      const end = Math.min(data.length, (b + 1) * size);
      for (let i = b * size; i < end; i += stride) {
        const v = Math.abs(data[i]);
        if (v > peak) peak = v;
      }
      peaks[b] = peak;
      if (peak > max) max = peak;
    }
    for (let b = 0; b < buckets; b++) peaks[b] /= max;
    wave.peaks = peaks;
    wave.duration = audio.duration;
    wave.state = 'ready';
  } catch {
    wave.state = 'error';
  }
  bump();
}

export function useWaveform(media: MediaItem | null | undefined): Wave | null {
  useSyncExternalStore(subscribe, getVersion);
  const id = media?.kind === 'audio' ? media.id : null;
  useEffect(() => {
    if (id == null || !media || waves.has(id)) return;
    waves.set(id, { peaks: null, duration: media.duration, state: 'loading' });
    if (media.size_bytes > 45 * 1024 * 1024) {
      waves.get(id)!.state = 'error';
      return;
    }
    buildWave(media);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return id != null ? (waves.get(id) ?? null) : null;
}

/** SVG path (viewBox 0..n by 0..2) for the slice of a waveform between two source times. */
export function wavePath(wave: Wave, from: number, to: number): { d: string; n: number } | null {
  if (!wave.peaks || wave.duration <= 0) return null;
  const N = wave.peaks.length;
  const i0 = Math.max(0, Math.floor((from / wave.duration) * N));
  const i1 = Math.min(N, Math.ceil((to / wave.duration) * N));
  if (i1 - i0 < 2) return null;
  const stride = Math.max(1, Math.ceil((i1 - i0) / 1200));
  const top: string[] = [];
  const bottom: string[] = [];
  for (let i = i0; i < i1; i += stride) {
    let p = 0;
    for (let j = i; j < Math.min(i1, i + stride); j++) p = Math.max(p, wave.peaks[j]);
    const x = i - i0;
    const h = Math.max(0.03, p * 0.92);
    top.push(`${x},${(1 - h).toFixed(3)}`);
    bottom.push(`${x},${(1 + h).toFixed(3)}`);
  }
  return { d: `M${top.join(' L')} L${bottom.reverse().join(' L')} Z`, n: i1 - i0 };
}
