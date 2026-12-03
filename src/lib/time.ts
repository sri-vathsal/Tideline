export const frameOf = (t: number, fps: number) => Math.round(t * fps);
export const q = (t: number, fps: number) => Math.round(t * fps) / fps;
export const qFloor = (t: number, fps: number) => Math.floor(t * fps + 1e-6) / fps;
export const qCeil = (t: number, fps: number) => Math.ceil(t * fps - 1e-6) / fps;
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const pad = (n: number) => String(n).padStart(2, '0');

/** Full timecode MM:SS:FF (hours appear once needed). */
export function tc(t: number, fps: number): string {
  const total = Math.abs(frameOf(t, fps));
  const f = total % fps;
  const s = Math.floor(total / fps);
  const h = Math.floor(s / 3600);
  return `${t < -1e-9 ? '-' : ''}${h ? `${pad(h)}:` : ''}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(f)}`;
}

/** Compact duration: 12f, 4s, 4s 12f, 1m 04s. */
export function span(t: number, fps: number): string {
  const total = Math.abs(frameOf(t, fps));
  const f = total % fps;
  const s = Math.floor(total / fps);
  if (s === 0) return `${f}f`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`;
  return f ? `${s}s ${pad(f)}f` : `${s}s`;
}

/** Signed frame/second delta, e.g. +12f, -1s 03f. */
export function delta(t: number, fps: number): string {
  const fr = frameOf(t, fps);
  if (fr === 0) return '±0';
  return `${fr > 0 ? '+' : '−'}${span(Math.abs(t), fps)}`;
}

export function clock(t: number): string {
  const s = Math.max(0, Math.round(t));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

export function fileSize(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function ago(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const s = Math.max(0, (Date.now() - then) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 14) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
