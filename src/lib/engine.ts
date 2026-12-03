import { getState, setState, subscribe } from './store';
import { docDuration } from './timelineOps';
import type { Clip, MediaItem } from './types';

const MAX_POOL = 28;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const easeOut = (k: number) => 1 - Math.pow(1 - k, 3);
const easeBack = (k: number) => {
  const c1 = 1.70158;
  return 1 + (c1 + 1) * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Pooled {
  el: HTMLVideoElement | HTMLAudioElement;
  url: string;
  kind: 'video' | 'audio';
  node: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  playPending: boolean;
  failed: boolean;
}

export interface ExportOptions {
  height: number;
  fps: number;
  mime: string;
  bitrate: number;
}

export function fadeFactor(c: Clip, local: number): number {
  let f = 1;
  if (c.fadeIn > 0) f = Math.min(f, local / c.fadeIn);
  if (c.fadeOut > 0) f = Math.min(f, (c.duration - local) / c.fadeOut);
  return clamp01(f);
}

function filterString(c: Clip, H: number): string {
  const parts: string[] = [];
  if (c.brightness !== 1) parts.push(`brightness(${c.brightness})`);
  if (c.contrast !== 1) parts.push(`contrast(${c.contrast})`);
  if (c.saturation !== 1) parts.push(`saturate(${c.saturation})`);
  if (c.hue !== 0) parts.push(`hue-rotate(${c.hue}deg)`);
  if (c.sepia > 0) parts.push(`sepia(${c.sepia})`);
  if (c.blur > 0) parts.push(`blur(${((c.blur * H) / 720).toFixed(2)}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

/**
 * Playback clock + canvas compositor + exporter.
 * The clock is the master; every media element is slaved to it, so what you see in the
 * preview is always the timeline at `time`, frame for frame.
 */
class Engine {
  time = 0;
  playing = false;
  exporting = false;
  filterSupported = true;
  masterVolume = 1;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private pool = new Map<string, Pooled>();
  private images = new Map<number, HTMLImageElement>();
  private timeListeners = new Set<(t: number) => void>();
  private fonts = new Set<string>();
  private raf = 0;
  private last = 0;
  private dirty = true;
  private running = false;
  private unsub: (() => void) | null = null;
  private actx: AudioContext | null = null;
  private master: GainNode | null = null;
  private liveKey = '';
  private skipSince = 0;
  private endExport: (() => void) | null = null;
  private progress: ((p: number) => void) | null = null;

  /* ---------------------------------------------------------------- lifecycle */

  attach(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.filterSupported = !!this.ctx && typeof (this.ctx as unknown as { filter?: unknown }).filter === 'string';
    this.resize();
    this.dirty = true;
  }

  detach(canvas: HTMLCanvasElement) {
    if (this.canvas === canvas) {
      this.canvas = null;
      this.ctx = null;
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.unsub = subscribe(() => {
      this.dirty = true;
    });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.unsub?.();
    this.unsub = null;
    this.playing = false;
    for (const id of [...this.pool.keys()]) this.release(id);
    this.images.clear();
    this.time = 0;
    this.liveKey = '';
  }

  onTime(fn: (t: number) => void) {
    this.timeListeners.add(fn);
    return () => {
      this.timeListeners.delete(fn);
    };
  }

  invalidate() {
    this.dirty = true;
  }

  /** Size the canvas buffer for preview (project aspect, capped at 1280 on the long edge). */
  resize() {
    const p = getState().project;
    if (!this.canvas || !p || this.exporting) return;
    const s = Math.min(1, 1280 / Math.max(p.width, p.height));
    const w = Math.max(2, Math.round((p.width * s) / 2) * 2);
    const h = Math.max(2, Math.round((p.height * s) / 2) * 2);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.dirty = true;
  }

  /* ---------------------------------------------------------------- transport */

  private emit() {
    for (const fn of this.timeListeners) fn(this.time);
  }

  get duration() {
    return docDuration(getState().doc);
  }

  seek(t: number) {
    if (this.exporting) return;
    const max = Math.max(this.duration + 10, 30);
    this.time = clamp(Number.isFinite(t) ? t : 0, 0, max);
    this.dirty = true;
    this.emit();
  }

  play() {
    if (this.exporting || this.playing) return;
    const end = this.duration;
    if (end <= 0) return;
    this.ensureAudio();
    const fps = getState().project?.fps ?? 30;
    if (this.time >= end - 0.5 / fps) {
      this.time = 0;
      this.emit();
    }
    this.playing = true;
    this.last = performance.now();
    // Touch every pooled element inside the user gesture so strict autoplay policies allow later starts.
    for (const p of this.pool.values()) {
      if (p.el.paused && !p.playPending) {
        p.playPending = true;
        p.el
          .play()
          .then(() => {
            p.playPending = false;
          })
          .catch(() => {
            p.playPending = false;
          });
      }
    }
    setState({ playing: true });
  }

  pause() {
    if (this.exporting) return;
    this.playing = false;
    for (const p of this.pool.values()) if (!p.el.paused) p.el.pause();
    this.dirty = true;
    if (getState().playing) setState({ playing: false });
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  step(frames: number) {
    const fps = getState().project?.fps ?? 30;
    this.pause();
    this.seek(Math.round(this.time * fps + frames) / fps);
  }

  setMasterVolume(v: number) {
    this.masterVolume = clamp(v, 0, 1);
    if (this.master) this.master.gain.value = this.masterVolume;
    else for (const p of this.pool.values()) if (!p.gain) p.el.volume = Math.min(p.el.volume, this.masterVolume);
  }

  private tick = (now: number) => {
    if (!this.running) return;
    const dt = Math.min(1, (now - this.last) / 1000);
    this.last = now;

    if (this.playing) {
      const end = this.duration;
      let t = this.time + dt;
      if (t >= end) {
        if (this.exporting) {
          this.time = end;
          this.playing = false;
          this.emit();
          this.progress?.(1);
          const cb = this.endExport;
          this.endExport = null;
          cb?.();
        } else if (getState().loop && end > 0) {
          t = 0;
        } else {
          this.time = end;
          this.emit();
          this.pause();
        }
      }
      if (this.playing) {
        this.time = t;
        this.emit();
        if (this.exporting) this.progress?.(end > 0 ? t / end : 1);
      }
    }

    if (this.playing) {
      this.dirty = false;
      this.sync();
      this.draw(now, true);
    } else if (this.dirty) {
      this.dirty = false;
      // Paused: paint what the elements already hold, then ask them to seek for the next paint.
      this.draw(now, false);
      this.sync();
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  /* ---------------------------------------------------------------- media pool */

  private create(clip: Clip, m: MediaItem): Pooled {
    const kind = clip.kind === 'video' ? 'video' : 'audio';
    const el = document.createElement(kind) as HTMLVideoElement | HTMLAudioElement;
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    const p: Pooled = { el, url: m.url, kind, node: null, gain: null, playPending: false, failed: false };
    const mark = () => {
      this.dirty = true;
    };
    el.addEventListener('seeked', mark);
    el.addEventListener('loadeddata', mark);
    el.addEventListener('canplay', mark);
    el.addEventListener('error', () => {
      p.failed = true;
      this.dirty = true;
    });
    el.src = m.url;
    this.pool.set(clip.id, p);
    if (this.actx) this.connect(p);
    return p;
  }

  private release(id: string) {
    const p = this.pool.get(id);
    if (!p) return;
    try {
      p.el.pause();
      p.node?.disconnect();
      p.gain?.disconnect();
      p.el.removeAttribute('src');
      p.el.load();
    } catch {
      /* element already gone */
    }
    this.pool.delete(id);
  }

  private image(m: MediaItem): HTMLImageElement {
    let img = this.images.get(m.id);
    if (!img || img.dataset.url !== m.url) {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.dataset.url = m.url;
      img.onload = () => {
        this.dirty = true;
      };
      img.src = m.url;
      this.images.set(m.id, img);
    }
    return img;
  }

  private ensureAudio() {
    if (this.actx) {
      if (this.actx.state === 'suspended') this.actx.resume().catch(() => {});
      return;
    }
    const AC: typeof AudioContext | undefined =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      this.actx = new AC();
      this.master = this.actx.createGain();
      this.master.gain.value = this.masterVolume;
      this.master.connect(this.actx.destination);
      for (const p of this.pool.values()) this.connect(p);
      if (this.actx.state === 'suspended') this.actx.resume().catch(() => {});
    } catch {
      this.actx = null;
      this.master = null;
    }
  }

  private connect(p: Pooled) {
    if (!this.actx || !this.master || p.node) return;
    try {
      p.node = this.actx.createMediaElementSource(p.el);
      p.gain = this.actx.createGain();
      p.gain.gain.value = 0;
      p.node.connect(p.gain);
      p.gain.connect(this.master);
      p.el.volume = 1;
    } catch {
      p.node = null;
      p.gain = null;
    }
  }

  private setGain(p: Pooled, g: number) {
    if (p.gain) {
      if (p.gain.gain.value !== g) p.gain.gain.value = g;
    } else {
      const v = clamp01(g * this.masterVolume);
      if (Math.abs(p.el.volume - v) > 0.001) p.el.volume = v;
    }
  }

  /** Slave every media element to the clock. */
  private sync() {
    const { doc, mediaById, project } = getState();
    const fps = project?.fps ?? 30;
    const t = this.time;
    const tracks = new Map(doc.tracks.map((tr) => [tr.id, tr]));

    const live: string[] = [];
    for (const c of doc.clips) if (t >= c.start && t < c.start + c.duration - 1e-6) live.push(c.id);
    const key = live.join(',');
    if (key !== this.liveKey) {
      this.liveKey = key;
      setState({ liveIds: live });
    }

    let list = doc.clips.filter((c) => (c.kind === 'video' || c.kind === 'audio') && c.mediaId != null);
    if (list.length > MAX_POOL) {
      const dist = (c: Clip) => (t < c.start ? c.start - t : t > c.start + c.duration ? t - c.start - c.duration : 0);
      list = [...list].sort((a, b) => dist(a) - dist(b)).slice(0, MAX_POOL);
    }

    const wanted = new Set<string>();
    for (const c of list) {
      const m = mediaById.get(c.mediaId!);
      if (!m) continue;
      wanted.add(c.id);
      let p = this.pool.get(c.id);
      if (p && p.url !== m.url) {
        this.release(c.id);
        p = undefined;
      }
      if (!p) p = this.create(c, m);
      if (p.failed) continue;
      const el = p.el;
      const tr = tracks.get(c.trackId);
      const local = t - c.start;
      const active = local >= 0 && local < c.duration - 1e-6;
      const rate = clamp(c.speed, 0.1, 8);
      if (el.playbackRate !== rate) {
        try {
          el.playbackRate = rate;
        } catch {
          /* unsupported rate */
        }
      }
      const maxT = Number.isFinite(el.duration) && el.duration > 0 ? el.duration - 0.02 : Infinity;
      const want = clamp(c.in + local * c.speed, 0, maxT);
      const audible = active && !c.muted && !tr?.muted && !(tr?.hidden && c.kind === 'video');
      this.setGain(p, audible ? c.volume * fadeFactor(c, local) : 0);

      if (active) {
        if (this.playing) {
          if (el.paused) {
            if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - want) > 0.08) el.currentTime = want;
            if (!p.playPending) {
              p.playPending = true;
              const done = () => {
                p.playPending = false;
              };
              el.play().then(done).catch(done);
            }
          } else if (!el.seeking && Math.abs(el.currentTime - want) > 0.3 * Math.max(1, c.speed)) {
            el.currentTime = want;
          }
        } else {
          if (!el.paused) el.pause();
          if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - want) > 0.4 / fps) el.currentTime = want;
        }
      } else {
        if (!el.paused && !p.playPending) el.pause();
        const ahead = c.start - t;
        const cue = clamp(c.in, 0, maxT);
        if (ahead > 0 && ahead < 2.5 && el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - cue) > 0.05) {
          el.currentTime = cue;
        }
      }
    }
    for (const id of [...this.pool.keys()]) if (!wanted.has(id)) this.release(id);
  }

  /* ---------------------------------------------------------------- compositor */

  private ensureFont(weight: number, family: string) {
    const spec = `${weight} 32px "${family}"`;
    if (this.fonts.has(spec)) return;
    this.fonts.add(spec);
    document.fonts
      ?.load(spec)
      .then(() => {
        this.dirty = true;
      })
      .catch(() => {});
  }

  private draw(now: number, force: boolean) {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;
    const { doc, mediaById, selection } = getState();
    const t = this.time;
    const W = canvas.width;
    const H = canvas.height;

    const active: Clip[] = [];
    for (let i = doc.tracks.length - 1; i >= 0; i--) {
      const tr = doc.tracks[i];
      if (tr.kind !== 'video' || tr.hidden) continue;
      for (const c of doc.clips) {
        if (c.trackId !== tr.id) continue;
        const local = t - c.start;
        if (local >= 0 && local < c.duration - 1e-6) active.push(c);
      }
    }

    // While scrubbing, hold the previous picture until pending seeks land instead of flashing black.
    if (!force) {
      const seeking = active.some((c) => {
        const p = c.kind === 'video' ? this.pool.get(c.id) : null;
        return !!p && !p.failed && (p.el.seeking || p.el.readyState < 2);
      });
      if (seeking) {
        if (!this.skipSince) this.skipSince = now;
        if (now - this.skipSince < 350) {
          this.dirty = true;
          return;
        }
      } else {
        this.skipSince = 0;
      }
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (this.filterSupported) ctx.filter = 'none';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    const outline = !this.playing && !this.exporting && selection.length === 1 ? selection[0] : null;
    for (const c of active) {
      try {
        this.drawClip(ctx, c, t - c.start, W, H, mediaById, outline === c.id);
      } catch {
        /* one bad clip must never blank the frame */
      }
    }
  }

  private drawClip(
    ctx: CanvasRenderingContext2D,
    c: Clip,
    local: number,
    W: number,
    H: number,
    mediaById: Map<number, MediaItem>,
    selected: boolean,
  ) {
    const alpha = clamp01(c.opacity) * fadeFactor(c, local);
    const k = c.duration > 0 ? clamp01(local / c.duration) : 0;
    let scale = c.scale;
    let ox = c.x;
    if (c.motion === 'zoom-in') scale *= 1 + 0.16 * k;
    else if (c.motion === 'zoom-out') scale *= 1.16 - 0.16 * k;
    else if (c.motion === 'pan-left') {
      scale *= 1.12;
      ox += 5 - 10 * k;
    } else if (c.motion === 'pan-right') {
      scale *= 1.12;
      ox += -5 + 10 * k;
    }

    ctx.save();
    ctx.globalCompositeOperation = c.blend || 'source-over';
    ctx.translate(W / 2 + (ox / 100) * W, H / 2 + (c.y / 100) * H);
    ctx.rotate((c.rotation * Math.PI) / 180);

    let bw = W;
    let bh = H;
    if (c.kind === 'text' && c.text) {
      // While a title is selected and paused, show it settled so it can be edited at its first frame.
      [bw, bh] = this.drawText(ctx, c, selected ? Math.max(local, 10) : local, H, selected ? Math.max(alpha, clamp01(c.opacity)) : alpha, scale);
    } else {
      ctx.scale(scale * (c.flip ? -1 : 1), scale);
      ctx.globalAlpha = alpha;
      if (c.kind === 'solid') {
        ctx.fillStyle = c.color;
        ctx.fillRect(-W / 2, -H / 2, W, H);
      } else {
        const m = c.mediaId != null ? mediaById.get(c.mediaId) : undefined;
        let src: CanvasImageSource | null = null;
        let sw = 0;
        let sh = 0;
        let problem = '';
        if (!m) problem = 'MEDIA OFFLINE';
        else if (c.kind === 'video') {
          const p = this.pool.get(c.id);
          if (p?.failed) problem = 'CAN’T DECODE THIS VIDEO';
          else if (p && p.el.readyState >= 2) {
            const v = p.el as HTMLVideoElement;
            src = v;
            sw = v.videoWidth;
            sh = v.videoHeight;
          }
        } else {
          const img = this.image(m);
          if (img.complete && img.naturalWidth > 0) {
            src = img;
            sw = img.naturalWidth;
            sh = img.naturalHeight;
          }
        }
        if (problem) {
          ctx.fillStyle = '#17191d';
          ctx.fillRect(-W / 2, -H / 2, W, H);
          ctx.fillStyle = '#ff6259';
          ctx.font = `600 ${Math.round(H / 22)}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(problem, 0, 0);
        } else if (src && sw > 0 && sh > 0) {
          const r = c.fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
          bw = sw * r;
          bh = sh * r;
          if (this.filterSupported) ctx.filter = filterString(c, H);
          ctx.drawImage(src, -bw / 2, -bh / 2, bw, bh);
        }
      }
    }

    if (selected) {
      if (this.filterSupported) ctx.filter = 'none';
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.shadowColor = 'transparent';
      const s = Math.abs(ctx.getTransform().a) || 1;
      ctx.lineWidth = 2 / Math.max(0.05, s);
      ctx.setLineDash([10 / s, 7 / s]);
      ctx.strokeStyle = '#ffc92e';
      ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
    }
    ctx.restore();
  }

  private drawText(ctx: CanvasRenderingContext2D, c: Clip, local: number, H: number, alpha: number, scale: number): [number, number] {
    const tp = c.text!;
    const px = Math.max(4, (tp.size * H) / 1080);
    this.ensureFont(tp.weight, tp.font);
    ctx.font = `${tp.weight} ${px.toFixed(1)}px "${tp.font}", "Instrument Sans", sans-serif`;
    const spaced = ctx as unknown as { letterSpacing?: string };
    if ('letterSpacing' in ctx) spaced.letterSpacing = `${(tp.spacing * px).toFixed(2)}px`;

    const full = (tp.uppercase ? tp.content.toUpperCase() : tp.content).split('\n');
    let lines = full;
    let a = alpha;
    let dy = 0;
    let sc = scale;
    const e = easeOut(clamp01(local / 0.5));
    if (tp.anim === 'fade') a *= e;
    else if (tp.anim === 'rise') {
      a *= e;
      dy = (1 - e) * px * 0.7;
    } else if (tp.anim === 'pop') {
      a *= clamp01(local / 0.15);
      sc *= 0.7 + 0.3 * easeBack(clamp01(local / 0.45));
    } else if (tp.anim === 'type') {
      const total = full.reduce((n, l) => n + l.length, 0);
      const span = Math.min(c.duration * 0.6, Math.max(0.4, total * 0.05));
      let left = Math.floor(total * clamp01(local / span));
      lines = full.map((l) => {
        const part = l.slice(0, Math.max(0, left));
        left -= l.length;
        return part;
      });
    }

    ctx.scale(sc, sc);
    ctx.translate(0, dy);
    const lineH = px * 1.16;
    const widths = full.map((l) => ctx.measureText(l).width);
    const bw = Math.max(1, ...widths);
    const bh = lineH * full.length;
    ctx.globalAlpha = a;

    const padX = tp.bg ? px * 0.45 : px * 0.12;
    const padY = tp.bg ? px * 0.22 : px * 0.06;
    if (tp.bg) {
      ctx.fillStyle = tp.bg;
      ctx.beginPath();
      const rr = ctx as unknown as { roundRect?: (x: number, y: number, w: number, h: number, r: number) => void };
      if (rr.roundRect) rr.roundRect(-bw / 2 - padX, -bh / 2 - padY, bw + padX * 2, bh + padY * 2, px * 0.14);
      else ctx.rect(-bw / 2 - padX, -bh / 2 - padY, bw + padX * 2, bh + padY * 2);
      ctx.fill();
    }
    if (tp.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = px * 0.16;
      ctx.shadowOffsetY = px * 0.04;
    }
    ctx.fillStyle = tp.color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    lines.forEach((ln, i) => {
      const w = widths[i];
      const x = tp.align === 'left' ? -bw / 2 : tp.align === 'right' ? bw / 2 - w : -w / 2;
      ctx.fillText(ln, x, -bh / 2 + lineH * (i + 0.5));
    });
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    if ('letterSpacing' in ctx) spaced.letterSpacing = '0px';
    return [bw + padX * 2, bh + padY * 2];
  }

  /* ---------------------------------------------------------------- export */

  private async preload(timeoutMs: number) {
    const started = performance.now();
    while (performance.now() - started < timeoutMs) {
      this.dirty = true;
      await wait(120);
      let ready = true;
      for (const p of this.pool.values()) {
        if (!p.failed && (p.el.readyState < 3 || p.el.seeking)) ready = false;
      }
      for (const img of this.images.values()) if (!img.complete) ready = false;
      if (ready && performance.now() - started > 400) return;
    }
  }

  /** Renders the timeline in real time into a video file using MediaRecorder. */
  async exportVideo(opts: ExportOptions, onProgress: (p: number) => void, signal: AbortSignal): Promise<Blob> {
    const canvas = this.canvas;
    const { project, doc } = getState();
    if (!canvas || !project) throw new Error('The preview is not ready yet.');
    const total = docDuration(doc);
    if (total <= 0) throw new Error('The timeline is empty — add a clip first.');
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      throw new Error('This browser cannot record video. Try a current Chrome, Edge or Firefox.');
    }

    this.pause();
    this.ensureAudio();
    this.exporting = true;
    setState({ exporting: true, loop: false });

    let stream: MediaStream | null = null;
    let dest: MediaStreamAudioDestinationNode | null = null;
    const onAbort = () => {
      const cb = this.endExport;
      this.endExport = null;
      this.playing = false;
      cb?.();
    };

    try {
      const h = opts.height;
      canvas.width = Math.max(2, Math.round((h * project.width) / project.height / 2) * 2);
      canvas.height = h;
      this.time = 0;
      this.emit();
      await this.preload(8000);
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

      stream = canvas.captureStream(opts.fps);
      if (this.actx && this.master) {
        dest = this.actx.createMediaStreamDestination();
        this.master.connect(dest);
        for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr);
      }
      const rec = new MediaRecorder(stream, {
        mimeType: opts.mime,
        videoBitsPerSecond: opts.bitrate,
        audioBitsPerSecond: 160000,
      });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      const stopped = new Promise<void>((resolve, reject) => {
        rec.onstop = () => resolve();
        rec.onerror = () => reject(new Error('The recorder stopped unexpectedly.'));
      });
      const finished = new Promise<void>((resolve) => {
        this.endExport = resolve;
      });
      this.progress = onProgress;
      signal.addEventListener('abort', onAbort);

      rec.start(500);
      this.last = performance.now();
      this.playing = true;
      setState({ playing: true });
      await finished;

      for (const p of this.pool.values()) if (!p.el.paused) p.el.pause();
      await wait(180);
      if (rec.state !== 'inactive') rec.stop();
      await stopped;
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      return new Blob(chunks, { type: opts.mime.split(';')[0] });
    } finally {
      signal.removeEventListener('abort', onAbort);
      this.progress = null;
      this.endExport = null;
      this.playing = false;
      this.exporting = false;
      stream?.getTracks().forEach((t) => t.stop());
      if (dest && this.master) {
        try {
          this.master.disconnect(dest);
        } catch {
          /* already disconnected */
        }
      }
      for (const p of this.pool.values()) if (!p.el.paused) p.el.pause();
      setState({ exporting: false, playing: false });
      this.resize();
      this.time = 0;
      this.emit();
      this.dirty = true;
    }
  }
}

export const engine = new Engine();
