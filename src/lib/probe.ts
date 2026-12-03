import { api, workspaceId } from './api';
import type { MediaItem } from './types';

export const MAX_UPLOAD = 50 * 1024 * 1024;

interface Probe {
  kind: MediaItem['kind'];
  duration: number;
  width: number;
  height: number;
  thumb: string | null;
}

function thumbOf(src: CanvasImageSource, w: number, h: number): string | null {
  if (!w || !h) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = Math.max(8, Math.round((200 * h) / w));
    canvas.getContext('2d')!.drawImage(src, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.6);
  } catch {
    return null;
  }
}

function listen(el: HTMLElement, ok: string, timeout: number, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (good: boolean) => {
      clearTimeout(timer);
      el.removeEventListener(ok, onOk);
      el.removeEventListener('error', onErr);
      if (good) resolve();
      else reject(new Error(message));
    };
    const onOk = () => finish(true);
    const onErr = () => finish(false);
    const timer = setTimeout(() => finish(false), timeout);
    el.addEventListener(ok, onOk);
    el.addEventListener('error', onErr);
  });
}

/** Read duration, dimensions and a poster frame from a local file before it is uploaded. */
export async function probeFile(file: File): Promise<Probe> {
  const kind = file.type.startsWith('video/')
    ? 'video'
    : file.type.startsWith('image/')
      ? 'image'
      : file.type.startsWith('audio/')
        ? 'audio'
        : null;
  if (!kind) throw new Error('Only video, image and audio files are supported');
  const url = URL.createObjectURL(file);
  try {
    if (kind === 'image') {
      const img = new Image();
      img.src = url;
      await listen(img, 'load', 15000, 'This image could not be read');
      return { kind, duration: 0, width: img.naturalWidth, height: img.naturalHeight, thumb: thumbOf(img, img.naturalWidth, img.naturalHeight) };
    }
    const el = document.createElement(kind);
    el.preload = 'auto';
    el.muted = true;
    el.src = url;
    const cant = `This browser can’t decode that ${kind} file`;
    await listen(el, kind === 'video' ? 'loadeddata' : 'loadedmetadata', 20000, cant);
    let duration = el.duration;
    if (!Number.isFinite(duration)) {
      // Some recordings report Infinity until the end has been touched once.
      el.currentTime = 1e7;
      await listen(el, 'seeked', 8000, cant).catch(() => {});
      duration = el.duration;
    }
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('Could not read the length of that file');
    if (kind === 'audio') return { kind, duration, width: 0, height: 0, thumb: null };
    const v = el as HTMLVideoElement;
    v.currentTime = Math.min(1, duration / 2);
    await listen(v, 'seeked', 8000, cant).catch(() => {});
    return { kind, duration, width: v.videoWidth, height: v.videoHeight, thumb: thumbOf(v, v.videoWidth, v.videoHeight) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function putWithProgress(url: string, file: File, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
    if (key) {
      xhr.setRequestHeader('apikey', key);
      xhr.setRequestHeader('authorization', `Bearer ${key}`);
    }
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Upload was rejected (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed — check your connection'));
    const body = new FormData();
    body.append('cacheControl', '3600');
    body.append('', file);
    xhr.send(body);
  });
}

export async function uploadMedia(file: File, onProgress: (p: number) => void): Promise<MediaItem> {
  if (file.size > MAX_UPLOAD) throw new Error('Files must be 50 MB or smaller');
  workspaceId();
  const meta = await probeFile(file);
  const ticket = await api<{ path: string; signedUrl: string }>('/api/upload', {
    method: 'POST',
    body: { fileName: file.name, contentType: file.type, size: file.size },
  });
  await putWithProgress(ticket.signedUrl, file, onProgress);
  return api<MediaItem>('/api/media', {
    method: 'POST',
    body: {
      name: file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Untitled',
      kind: meta.kind,
      storage_path: ticket.path,
      duration: meta.duration,
      width: meta.width,
      height: meta.height,
      size_bytes: file.size,
      thumb: meta.thumb,
    },
  });
}
