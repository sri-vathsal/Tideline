import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, Loader2, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { api } from '../lib/api';
import { emptyDoc, normalizeDoc } from '../lib/doc';
import { ASPECTS, FPS_OPTIONS } from '../lib/presets';
import { ago, clock } from '../lib/time';
import type { ProjectRow } from '../lib/types';
import { Logo, Modal, Seg } from '../components/ui';

const KIND_COLOR: Record<string, string> = {
  video: 'var(--color-clip-video)',
  image: 'var(--color-clip-image)',
  audio: 'var(--color-clip-audio)',
  text: 'var(--color-clip-text)',
  solid: 'var(--color-clip-solid)',
};

function MiniTimeline({ project }: { project: ProjectRow }) {
  const doc = useMemo(() => normalizeDoc(project.timeline), [project.timeline]);
  const total = Math.max(1, ...doc.clips.map((c) => c.start + c.duration));
  return (
    <div className="grid-paper flex h-full flex-col justify-center gap-1 bg-well px-3 py-3" aria-hidden="true">
      {doc.clips.length === 0 ? (
        <p className="text-center font-mono text-[11px] uppercase tracking-widest text-faint">Empty timeline</p>
      ) : (
        doc.tracks.map((tr) => (
          <div key={tr.id} className="relative h-2.5 rounded-sm bg-white/[0.04]">
            {doc.clips
              .filter((c) => c.trackId === tr.id)
              .map((c) => (
                <span
                  key={c.id}
                  className="absolute inset-y-0 rounded-sm"
                  style={{ left: `${(c.start / total) * 100}%`, width: `${Math.max(0.8, (c.duration / total) * 100)}%`, background: KIND_COLOR[c.kind] }}
                />
              ))}
          </div>
        ))
      )}
    </div>
  );
}

function NewProjectModal({ onClose, onCreated }: { onClose: () => void; onCreated: (p: ProjectRow) => void }) {
  const [name, setName] = useState('');
  const [aspect, setAspect] = useState('16:9');
  const [fps, setFps] = useState('30');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nameError = !name.trim() ? 'Give the project a name' : '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (nameError) return;
    const a = ASPECTS.find((x) => x.id === aspect)!;
    setBusy(true);
    setError('');
    try {
      const p = await api<ProjectRow>('/api/projects', {
        method: 'POST',
        body: { name: name.trim(), width: a.w, height: a.h, aspect: a.id, fps: Number(fps), timeline: emptyDoc() },
      });
      onCreated(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the project');
      setBusy(false);
    }
  };

  return (
    <Modal title="New project" onClose={onClose} locked={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block">
          <span className="label mb-1.5 block">Name</span>
          <input
            autoFocus
            className="field h-10"
            placeholder="Saturday surf edit"
            value={name}
            maxLength={80}
            aria-invalid={touched && !!nameError}
            aria-describedby="name-error"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched(true)}
          />
          {touched && nameError && (
            <span id="name-error" className="mt-1 block text-xs text-miss">
              {nameError}
            </span>
          )}
        </label>
        <div>
          <span className="label mb-1.5 block">Frame</span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ASPECTS.map((a) => {
              const on = aspect === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setAspect(a.id)}
                  className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${on ? 'border-tape bg-tape/10' : 'border-line bg-well hover:border-line-strong'}`}
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center">
                    <span className={`block rounded-[2px] border-2 ${on ? 'border-tape' : 'border-muted'}`} style={{ width: a.w >= a.h ? 24 : (24 * a.w) / a.h, height: a.h >= a.w ? 24 : (24 * a.h) / a.w }} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-fg">
                      {a.label} · {a.id}
                    </span>
                    <span className="block truncate text-[10px] text-muted">{a.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <span className="label mb-1.5 block">Frame rate</span>
          <Seg label="Frame rate" value={fps} options={FPS_OPTIONS.map((f) => ({ id: String(f), label: `${f} fps` }))} onChange={setFps} />
        </div>
        {error && (
          <p className="flex items-start gap-2 rounded-lg bg-miss/10 p-3 text-sm text-miss" role="alert">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" /> {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-line" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-tape" disabled={busy}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} Create project
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Projects() {
  const nav = useNavigate();
  const [items, setItems] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<ProjectRow | null>(null);

  const fetchItems = async () => {
    try {
      setError('');
      setItems(await api<ProjectRow[]>('/api/projects'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load projects');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    document.title = 'Projects — Tapeline';
    fetchItems();
  }, []);

  const run = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id);
    setNotice('');
    try {
      await fn();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusyId(null);
    }
  };

  const fork = (p: ProjectRow) =>
    run(p.id, async () => {
      const copy = await api<ProjectRow>('/api/projects', { method: 'POST', body: { from_id: p.id, name: p.is_template ? p.name : `${p.name} copy` } });
      if (p.is_template) nav(`/edit/${copy.id}`);
      else await fetchItems();
    });

  const rename = () => {
    if (!renaming) return;
    const name = renaming.name.trim();
    const current = items.find((p) => p.id === renaming.id);
    if (!name) return;
    if (name === current?.name) {
      setRenaming(null);
      return;
    }
    run(renaming.id, async () => {
      await api('/api/projects', { method: 'PUT', body: { id: renaming.id, name } });
      setRenaming(null);
      await fetchItems();
    });
  };

  const remove = (p: ProjectRow) =>
    run(p.id, async () => {
      await api('/api/projects', { method: 'DELETE', body: { id: p.id } });
      setRemoving(null);
      await fetchItems();
    });

  const templates = items.filter((p) => p.is_template);
  const mine = items.filter((p) => !p.is_template);

  const card = (p: ProjectRow) => {
    const busy = busyId === p.id;
    const editing = renaming?.id === p.id;
    const clipCount = Array.isArray((p.timeline as { clips?: unknown[] })?.clips) ? (p.timeline as { clips: unknown[] }).clips.length : 0;
    return (
      <article key={p.id} className="group flex flex-col overflow-hidden rounded-xl border border-line bg-panel transition-colors hover:border-line-strong">
        <div className="relative h-32">
          <MiniTimeline project={p} />
          {p.is_template && <span className="absolute left-2.5 top-2.5 rounded bg-tape px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-tape-ink">Starter template</span>}
          <span className="absolute bottom-2.5 right-2.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[11px] text-white">{clock(p.duration || 0)}</span>
        </div>
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div className="min-w-0">
            {editing ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  rename();
                }}
              >
                <input
                  autoFocus
                  aria-label="Project name"
                  className="field h-9"
                  value={renaming.name}
                  maxLength={80}
                  aria-invalid={!renaming.name.trim()}
                  onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
                  onBlur={rename}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
                {!renaming.name.trim() && <span className="mt-1 block text-xs text-miss">Name cannot be empty</span>}
              </form>
            ) : (
              <h3 className="truncate font-display text-xl font-bold uppercase tracking-wide text-fg" title={p.name}>
                {p.name}
              </h3>
            )}
            <p className="mt-1 font-mono text-[11px] text-muted">
              {p.aspect} · {p.fps} fps · {clipCount} clip{clipCount === 1 ? '' : 's'}
              {!p.is_template && ` · edited ${ago(p.updated_at)}`}
            </p>
          </div>
          <div className="mt-auto flex items-center gap-1.5">
            {p.is_template ? (
              <button type="button" className="btn btn-tape flex-1" disabled={busy} onClick={() => fork(p)}>
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Copy size={15} />} Use this template
              </button>
            ) : (
              <>
                <Link to={`/edit/${p.id}`} className="btn btn-tape flex-1">
                  Open editor
                </Link>
                <button type="button" className="icon-btn h-9 w-9" title="Rename" aria-label={`Rename ${p.name}`} disabled={busy} onClick={() => setRenaming({ id: p.id, name: p.name })}>
                  <Pencil size={15} />
                </button>
                <button type="button" className="icon-btn h-9 w-9" title="Duplicate" aria-label={`Duplicate ${p.name}`} disabled={busy} onClick={() => fork(p)}>
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Copy size={15} />}
                </button>
                <button type="button" className="icon-btn h-9 w-9 hover:!text-miss" title="Delete" aria-label={`Delete ${p.name}`} disabled={busy} onClick={() => setRemoving(p)}>
                  <Trash2 size={15} />
                </button>
              </>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="min-h-dvh bg-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" aria-label="Tapeline home">
            <Logo />
          </Link>
          <button type="button" className="btn btn-tape" onClick={() => setCreating(true)}>
            <Plus size={16} /> New project
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-5xl font-black uppercase leading-none tracking-tight sm:text-6xl">Your cuts</h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
              Projects save automatically to this browser’s workspace — no account needed. Open one to keep cutting, or start from the template to see every feature in place.
            </p>
          </div>
        </div>

        {notice && (
          <p className="mb-6 flex items-center gap-2 rounded-lg bg-miss/10 px-3 py-2.5 text-sm text-miss" role="alert">
            <TriangleAlert size={16} className="shrink-0" /> {notice}
          </p>
        )}

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading projects">
            {[0, 1, 2].map((i) => (
              <div key={i} className="overflow-hidden rounded-xl border border-line bg-panel">
                <div className="skeleton h-32" />
                <div className="space-y-3 p-4">
                  <div className="skeleton h-5 w-2/3 rounded" />
                  <div className="skeleton h-3 w-1/2 rounded" />
                  <div className="skeleton h-9 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="rounded-xl border border-miss/40 bg-miss/5 px-6 py-12 text-center">
            <TriangleAlert className="mx-auto text-miss" size={28} />
            <p className="mt-3 font-display text-2xl font-bold uppercase tracking-wide">Couldn’t load your projects</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted">{error}</p>
            <button
              type="button"
              className="btn btn-tape mt-5"
              onClick={() => {
                setLoading(true);
                fetchItems();
              }}
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <section aria-labelledby="mine">
              <h2 id="mine" className="label mb-3">
                In this workspace · {mine.length}
              </h2>
              {mine.length === 0 ? (
                <div className="grid-paper rounded-xl border border-dashed border-line-strong px-6 py-12 text-center">
                  <p className="font-display text-2xl font-bold uppercase tracking-wide">No projects yet</p>
                  <p className="mx-auto mt-1 max-w-sm text-sm text-muted">Start a blank timeline, or copy the starter template below — it comes with clips, titles and music already cut.</p>
                  <button type="button" className="btn btn-tape mt-5" onClick={() => setCreating(true)}>
                    <Plus size={16} /> New project
                  </button>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{mine.map(card)}</div>
              )}
            </section>
            {templates.length > 0 && (
              <section aria-labelledby="templates" className="mt-10">
                <h2 id="templates" className="label mb-3">
                  Start from a template
                </h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{templates.map(card)}</div>
              </section>
            )}
          </>
        )}
      </main>

      {creating && <NewProjectModal onClose={() => setCreating(false)} onCreated={(p) => nav(`/edit/${p.id}`)} />}
      {removing && (
        <Modal title="Delete project" onClose={() => setRemoving(null)} locked={busyId === removing.id}>
          <p className="text-sm leading-relaxed text-muted">
            <span className="font-semibold text-fg">{removing.name}</span> and its timeline will be removed for good. Uploaded media stays in your library.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-line" onClick={() => setRemoving(null)} disabled={busyId === removing.id}>
              Keep it
            </button>
            <button type="button" className="btn btn-danger" onClick={() => remove(removing)} disabled={busyId === removing.id}>
              {busyId === removing.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />} Delete project
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
