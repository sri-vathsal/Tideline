import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Loader2, TriangleAlert } from 'lucide-react';
import { engine } from '../../lib/engine';
import { useEditor } from '../../lib/store';
import { docDuration } from '../../lib/timelineOps';
import { clock, fileSize } from '../../lib/time';
import { Modal, Seg } from '../ui';

const FORMATS = [
  { id: 'mp4', label: 'MP4', ext: 'mp4', mimes: ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'] },
  { id: 'webm', label: 'WebM', ext: 'webm', mimes: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'] },
];
const QUALITY = { draft: 0.55, good: 1, best: 1.7 } as const;
const BASE_RATE: Record<number, number> = { 480: 2_500_000, 720: 5_000_000, 1080: 9_000_000 };

export default function ExportDialog({ onClose }: { onClose: () => void }) {
  const project = useEditor((s) => s.project)!;
  const doc = useEditor((s) => s.doc);
  const total = useMemo(() => docDuration(doc), [doc]);
  const formats = useMemo(
    () =>
      typeof MediaRecorder === 'undefined'
        ? []
        : FORMATS.flatMap((f) => {
            const mime = f.mimes.find((m) => MediaRecorder.isTypeSupported(m));
            return mime ? [{ ...f, mime }] : [];
          }),
    [],
  );
  const [format, setFormat] = useState(formats[0]?.id ?? 'webm');
  const [res, setRes] = useState(720);
  const [quality, setQuality] = useState<keyof typeof QUALITY>('good');
  const [phase, setPhase] = useState<'setup' | 'rendering' | 'done' | 'error'>('setup');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ url: string; size: number; name: string } | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result.url);
    },
    [result],
  );

  const landscape = project.width >= project.height;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const outH = landscape ? res : even((res * project.height) / project.width);
  const outW = landscape ? even((res * project.width) / project.height) : res;
  const chosen = formats.find((f) => f.id === format);

  const start = async () => {
    if (!chosen) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setPhase('rendering');
    setProgress(0);
    setError('');
    try {
      const blob = await engine.exportVideo(
        { height: outH, fps: project.fps, mime: chosen.mime, bitrate: Math.round(BASE_RATE[res] * QUALITY[quality]) },
        setProgress,
        ctrl.signal,
      );
      const name = `${project.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'tapeline-export'}.${chosen.ext}`;
      const url = URL.createObjectURL(blob);
      setResult({ url, size: blob.size, name });
      setPhase('done');
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setPhase('setup');
        return;
      }
      setError(err instanceof Error ? err.message : 'Export failed');
      setPhase('error');
    }
  };

  return (
    <Modal title="Export video" onClose={onClose} locked={phase === 'rendering'}>
      {formats.length === 0 ? (
        <div className="flex gap-3 rounded-lg bg-miss/10 p-3 text-sm text-miss">
          <TriangleAlert size={18} className="mt-0.5 shrink-0" />
          <p>This browser can’t record video from a canvas. Open the project in a current Chrome, Edge or Firefox to export.</p>
        </div>
      ) : phase === 'rendering' ? (
        <div className="space-y-4" data-export="rendering">
          <div className="flex items-center gap-3">
            <Loader2 size={20} className="animate-spin text-tape" />
            <div>
              <p className="text-sm font-semibold">Rendering in real time…</p>
              <p className="text-xs text-muted">
                {clock(progress * total)} of {clock(total)} · keep this tab visible until it finishes
              </p>
            </div>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <div className="h-full bg-tape" style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-sm font-bold text-tape">{Math.round(progress * 100)}%</span>
            <button type="button" className="btn btn-line" onClick={() => abort.current?.abort()}>
              Cancel
            </button>
          </div>
        </div>
      ) : phase === 'done' && result ? (
        <div className="space-y-4" data-export="done">
          <div className="flex items-center gap-3 rounded-lg bg-align/10 p-3 text-align">
            <Check size={20} className="shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold">Export finished</p>
              <p className="truncate font-mono text-xs">
                {result.name} · {fileSize(result.size)}
              </p>
            </div>
          </div>
          <video src={result.url} controls playsInline className="w-full rounded-lg border border-line bg-black" style={{ aspectRatio: `${project.width} / ${project.height}`, maxHeight: '40vh' }} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn btn-line" onClick={() => setPhase('setup')}>
              Export again
            </button>
            <a className="btn btn-tape" href={result.url} download={result.name}>
              <Download size={15} /> Download file
            </a>
          </div>
        </div>
      ) : (
        <div className="space-y-4" data-export="setup">
          {phase === 'error' && (
            <div className="flex gap-3 rounded-lg bg-miss/10 p-3 text-sm text-miss" role="alert">
              <TriangleAlert size={18} className="mt-0.5 shrink-0" />
              <p>{error}</p>
            </div>
          )}
          <div>
            <p className="label mb-1.5">Resolution</p>
            <Seg
              label="Resolution"
              value={String(res)}
              options={[
                { id: '480', label: '480p' },
                { id: '720', label: '720p' },
                { id: '1080', label: '1080p' },
              ]}
              onChange={(v) => setRes(Number(v))}
            />
          </div>
          <div>
            <p className="label mb-1.5">Quality</p>
            <Seg
              label="Quality"
              value={quality}
              options={[
                { id: 'draft', label: 'Draft' },
                { id: 'good', label: 'Good' },
                { id: 'best', label: 'Best' },
              ]}
              onChange={setQuality}
            />
          </div>
          <div>
            <p className="label mb-1.5">Format</p>
            <Seg label="Format" value={format} options={formats.map((f) => ({ id: f.id, label: f.label }))} onChange={setFormat} />
            {formats.length === 1 && <p className="mt-1.5 text-[11px] text-muted">This browser records {formats[0].label} only.</p>}
            {format === 'webm' && <p className="mt-1.5 text-[11px] text-muted">Browser-recorded WebM plays everywhere Chrome and Firefox do, but some players can’t show its total length or scrub it.</p>}
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              ['Frame', `${outW}×${outH}`],
              ['Rate', `${project.fps} fps`],
              ['Render time', `≈ ${clock(total)}`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-line bg-well py-2">
                <dd className="font-mono text-sm font-bold text-fg">{v}</dd>
                <dt className="text-[10px] uppercase tracking-wider text-muted">{k}</dt>
              </div>
            ))}
          </dl>
          <p className="text-xs leading-relaxed text-muted">
            The timeline plays through once while the browser records picture and sound, so a {clock(total)} cut takes about {clock(total)} to render. Nothing is uploaded — the file is made on this device.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-line" onClick={onClose}>
              Close
            </button>
            <button type="button" className="btn btn-tape" onClick={start} disabled={total <= 0 || !chosen}>
              <Download size={15} /> Render {chosen?.label}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
