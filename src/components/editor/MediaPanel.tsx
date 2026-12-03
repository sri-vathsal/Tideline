import { useMemo, useRef, useState } from 'react';
import { Film, Image as ImageIcon, Loader2, Music, Plus, Search, Trash2, TriangleAlert, Upload, X } from 'lucide-react';
import { api } from '../../lib/api';
import { addMediaClip, notify } from '../../lib/actions';
import { MAX_UPLOAD, uploadMedia } from '../../lib/probe';
import { setMedia, setState, useEditor } from '../../lib/store';
import { useWaveform, wavePath } from '../../lib/thumbs';
import { clock, fileSize } from '../../lib/time';
import { uid } from '../../lib/doc';
import type { MediaItem } from '../../lib/types';
import { dropTargetAt } from './Timeline';

interface UploadRow {
  id: string;
  name: string;
  progress: number;
  error?: string;
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'video', label: 'Video' },
  { id: 'image', label: 'Images' },
  { id: 'audio', label: 'Audio' },
] as const;

function AudioThumb({ m }: { m: MediaItem }) {
  const wave = useWaveform(m);
  const state = wave?.state;
  const path = useMemo(() => (wave && state === 'ready' ? wavePath(wave, 0, wave.duration) : null), [wave, state]);
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-clip-audio/35">
      {path ? (
        <svg className="h-3/5 w-[88%]" viewBox={`0 0 ${path.n} 2`} preserveAspectRatio="none">
          <path d={path.d} fill="#b9e5b2" />
        </svg>
      ) : (
        <Music size={22} className="text-[#b9e5b2]" />
      )}
    </div>
  );
}

function MediaCard({ m, usedBy, onAdd, onDeleted }: { m: MediaItem; usedBy: number; onAdd: () => void; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const Icon = m.kind === 'video' ? Film : m.kind === 'image' ? ImageIcon : Music;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.pointerType !== 'mouse' || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    let active = false;
    const move = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      active = true;
      setState({ libDrag: { media: m, x: ev.clientX, y: ev.clientY } });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!active) return;
      const target = dropTargetAt(ev.clientX, ev.clientY, m);
      setState({ libDrag: null });
      if (target) {
        addMediaClip(m, target);
        onAdd();
      } else notify(`Drop it on ${m.kind === 'audio' ? 'an audio' : 'a video'} track`, 'warn');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api('/api/media', { method: 'DELETE', body: { id: m.id } });
      onDeleted();
      notify(`Deleted “${m.name}”`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete', 'warn');
      setBusy(false);
      setConfirm(false);
    }
  };

  return (
    <div
      data-media={m.id}
      onPointerDown={onPointerDown}
      onDoubleClick={() => {
        addMediaClip(m);
        onAdd();
      }}
      className="group relative cursor-grab overflow-hidden rounded-lg border border-line bg-raised transition-colors hover:border-line-strong"
    >
      <div className="relative aspect-video overflow-hidden bg-black">
        {m.kind === 'audio' ? (
          <AudioThumb m={m} />
        ) : m.thumb || m.kind === 'image' ? (
          <img src={m.thumb || m.url} alt="" draggable={false} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center bg-clip-video/30">
            <Film size={22} className="text-[#a9c8f0]" />
          </div>
        )}
        <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
          <Icon size={10} />
          {m.kind === 'image' ? 'Still' : m.duration < 1 ? `${m.duration.toFixed(1)}s` : clock(m.duration)}
        </span>
        {m.is_stock && (
          <span className="absolute right-1.5 top-1.5 rounded bg-tape px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-tape-ink">Stock</span>
        )}
        <button
          type="button"
          aria-label={`Add ${m.name} at the playhead`}
          title="Add at playhead"
          onClick={() => {
            addMediaClip(m);
            onAdd();
          }}
          className="absolute bottom-1.5 right-1.5 grid h-8 w-8 place-items-center rounded-full bg-tape text-tape-ink shadow-lg transition-transform hover:scale-110"
        >
          <Plus size={17} strokeWidth={2.6} />
        </button>
      </div>
      <div className="flex items-center gap-1 px-2 py-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-fg" title={m.name}>
            {m.name}
          </p>
          <p className="truncate font-mono text-[10px] text-muted">
            {m.kind === 'audio' ? fileSize(m.size_bytes) : `${m.width}×${m.height}`}
          </p>
        </div>
        {!m.is_stock &&
          (confirm ? (
            <button type="button" disabled={busy} onClick={remove} className="flex h-6 shrink-0 items-center gap-1 rounded bg-miss px-1.5 text-[10px] font-bold text-ink">
              {busy ? <Loader2 size={11} className="animate-spin" /> : usedBy ? `In ${usedBy} clip${usedBy > 1 ? 's' : ''} — delete?` : 'Delete?'}
            </button>
          ) : (
            <button
              type="button"
              aria-label={`Delete ${m.name}`}
              title="Delete upload"
              onClick={() => {
                setConfirm(true);
                window.setTimeout(() => setConfirm(false), 3200);
              }}
              className="grid h-6 w-6 shrink-0 place-items-center rounded text-muted hover:bg-hover hover:text-miss"
            >
              <Trash2 size={13} />
            </button>
          ))}
      </div>
    </div>
  );
}

export default function MediaPanel({ onAdded }: { onAdded?: () => void }) {
  const media = useEditor((s) => s.media);
  const clips = useEditor((s) => s.doc.clips);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const [query, setQuery] = useState('');
  const [uploads, setUploads] = useState<UploadRow[]>([]);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    try {
      setMedia(await api<MediaItem[]>('/api/media'));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not refresh the library', 'warn');
    }
  };

  const handleFiles = async (list: FileList | File[]) => {
    for (const file of Array.from(list)) {
      const id = uid();
      const patch = (p: Partial<UploadRow>) => setUploads((rows) => rows.map((r) => (r.id === id ? { ...r, ...p } : r)));
      setUploads((rows) => [...rows, { id, name: file.name, progress: 0 }]);
      if (!/^(video|image|audio)\//.test(file.type)) {
        patch({ error: 'Not a video, image or audio file' });
        continue;
      }
      if (file.size > MAX_UPLOAD) {
        patch({ error: `Too large (${fileSize(file.size)}) — the limit is 50 MB` });
        continue;
      }
      try {
        await uploadMedia(file, (progress) => patch({ progress }));
        setUploads((rows) => rows.filter((r) => r.id !== id));
        await refresh();
        notify(`Uploaded “${file.name}”`, 'ok');
      } catch (err) {
        patch({ error: err instanceof Error ? err.message : 'Upload failed' });
      }
    }
  };

  const usage = useMemo(() => {
    const map = new Map<number, number>();
    for (const c of clips) if (c.mediaId != null) map.set(c.mediaId, (map.get(c.mediaId) || 0) + 1);
    return map;
  }, [clips]);

  const shown = media.filter((m) => (filter === 'all' || m.kind === filter) && m.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
      }}
    >
      <div className="space-y-2.5 border-b border-line p-3">
        <input
          ref={inputRef}
          type="file"
          accept="video/*,image/*,audio/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={`flex w-full items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-3 text-sm font-semibold transition-colors ${
            over ? 'border-tape bg-tape/10 text-tape' : 'border-line-strong text-fg hover:border-tape hover:text-tape'
          }`}
        >
          <Upload size={16} />
          {over ? 'Drop to upload' : 'Upload media'}
        </button>
        <p className="text-[11px] leading-snug text-muted">Video, images or audio up to 50 MB. Drop files anywhere on this panel.</p>

        {uploads.map((u) => (
          <div key={u.id} className={`rounded-md border px-2.5 py-2 text-xs ${u.error ? 'border-miss/60 bg-miss/10' : 'border-line bg-well'}`}>
            <div className="flex items-center gap-2">
              {u.error ? <TriangleAlert size={13} className="shrink-0 text-miss" /> : <Loader2 size={13} className="shrink-0 animate-spin text-tape" />}
              <span className="min-w-0 flex-1 truncate font-semibold">{u.name}</span>
              {u.error ? (
                <button type="button" aria-label="Dismiss" className="text-muted hover:text-fg" onClick={() => setUploads((rows) => rows.filter((r) => r.id !== u.id))}>
                  <X size={13} />
                </button>
              ) : (
                <span className="font-mono text-[11px] text-muted">{Math.round(u.progress * 100)}%</span>
              )}
            </div>
            {u.error ? (
              <p className="mt-1 text-[11px] text-miss">{u.error}</p>
            ) : (
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line">
                <div className="h-full bg-tape transition-[width]" style={{ width: `${Math.max(4, u.progress * 100)}%` }} />
              </div>
            )}
          </div>
        ))}

        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input aria-label="Search library" className="field pl-8" placeholder="Search library" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="flex gap-1" role="group" aria-label="Filter media">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`h-7 flex-1 rounded-md text-xs font-semibold transition-colors ${filter === f.id ? 'bg-fg text-ink' : 'bg-raised text-muted hover:text-fg'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3">
        {shown.length === 0 ? (
          <div className="px-2 py-10 text-center">
            <p className="text-sm font-semibold text-fg">{media.length ? 'Nothing matches' : 'The library is empty'}</p>
            <p className="mt-1 text-xs text-muted">{media.length ? 'Try a different search or filter.' : 'Upload a file to get started.'}</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {shown.map((m) => (
              <MediaCard key={m.id} m={m} usedBy={usage.get(m.id) || 0} onAdd={() => onAdded?.()} onDeleted={refresh} />
            ))}
          </div>
        )}
        <p className="mt-4 text-center text-[11px] leading-snug text-muted">Drag onto a track, double-click, or press + to add at the playhead.</p>
      </div>
    </div>
  );
}
