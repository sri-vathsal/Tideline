import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Film, Loader2, Ruler, SlidersHorizontal, TriangleAlert, Type, X } from 'lucide-react';
import { api, apiHeaders } from '../lib/api';
import { engine } from '../lib/engine';
import { normalizeDoc } from '../lib/doc';
import { useMediaQuery } from '../lib/hooks';
import { getState, redo, resetStore, setMedia, setState, subscribe, undo, useEditor } from '../lib/store';
import { docDuration } from '../lib/timelineOps';
import { addMarker, deleteSelected, duplicateSelected, notify, nudgeSelected, selectAll, splitAtPlayhead, trimSelectedToPlayhead } from '../lib/actions';
import type { MediaItem, ProjectRow } from '../lib/types';
import TopBar from '../components/editor/TopBar';
import Preview from '../components/editor/Preview';
import Timeline, { fitTimeline, zoomTo } from '../components/editor/Timeline';
import MediaPanel from '../components/editor/MediaPanel';
import TitlesPanel from '../components/editor/TitlesPanel';
import Inspector from '../components/editor/Inspector';
import AlignmentPanel from '../components/editor/AlignmentPanel';
import ExportDialog from '../components/editor/ExportDialog';
import ShortcutsDialog from '../components/editor/ShortcutsDialog';

type Sheet = 'media' | 'titles' | 'inspect' | 'align';

function savePayload() {
  const s = getState();
  if (!s.project) return null;
  const { id, name, width, height, fps, aspect } = s.project;
  return { id, name, width, height, fps, aspect, timeline: s.doc, duration: docDuration(s.doc) };
}

function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: string; badge?: number }[] }) {
  return (
    <div className="flex h-10 shrink-0 border-b border-line" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`relative flex flex-1 items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-wider transition-colors ${
            value === t.id ? 'text-fg' : 'text-muted hover:text-fg'
          }`}
        >
          {t.label}
          {!!t.badge && <span className="rounded-full bg-miss px-1.5 font-mono text-[10px] leading-4 text-ink">{t.badge}</span>}
          {value === t.id && <span className="absolute inset-x-3 bottom-0 h-0.5 bg-tape" />}
        </button>
      ))}
    </div>
  );
}

export default function Editor() {
  const { id } = useParams();
  const nav = useNavigate();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [leftTab, setLeftTab] = useState<'media' | 'titles'>('media');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const desktop = useMediaQuery('(min-width: 1024px)');
  const rightTab = useEditor((s) => s.rightTab);
  const toast = useEditor((s) => s.toast);
  const libDrag = useEditor((s) => s.libDrag);
  const selCount = useEditor((s) => s.selection.length);
  const saveNow = useRef<() => void>(() => {});
  const modal = useRef(false);
  modal.current = exportOpen || keysOpen;

  /* load project + library */
  useEffect(() => {
    let dead = false;
    setStatus('loading');
    (async () => {
      try {
        const [p, media] = await Promise.all([
          api<ProjectRow>(`/api/projects?id=${encodeURIComponent(id || '')}`),
          api<MediaItem[]>('/api/media'),
        ]);
        if (dead) return;
        if (p.is_template) {
          const copy = await api<ProjectRow>('/api/projects', { method: 'POST', body: { from_id: p.id, name: p.name } });
          if (!dead) nav(`/edit/${copy.id}`, { replace: true });
          return;
        }
        resetStore();
        setMedia(media);
        setState({
          project: { id: p.id, name: p.name, width: p.width, height: p.height, fps: p.fps, aspect: p.aspect },
          doc: normalizeDoc(p.timeline),
        });
        document.title = `${p.name} — Tapeline`;
        setStatus('ready');
      } catch (err) {
        if (dead) return;
        setError(err instanceof Error ? err.message : 'Could not open the project');
        setStatus('error');
      }
    })();
    return () => {
      dead = true;
    };
  }, [id, attempt, nav]);

  /* engine lifecycle */
  useEffect(() => {
    if (status !== 'ready') return;
    engine.start();
    engine.seek(0);
    return () => {
      engine.stop();
      document.title = 'Tapeline — browser video editor';
    };
  }, [status]);

  /* autosave */
  useEffect(() => {
    if (status !== 'ready') return;
    let timer = 0;
    let savedRev = getState().rev;
    let seenRev = savedRev;
    let inflight = false;
    const save = async () => {
      const payload = savePayload();
      const rev = getState().rev;
      if (!payload || inflight || rev === savedRev) return;
      inflight = true;
      setState({ saveState: 'saving' });
      try {
        await api('/api/projects', { method: 'PUT', body: payload });
        savedRev = rev;
        setState({ saveState: getState().rev === rev ? 'saved' : 'dirty' });
      } catch {
        setState({ saveState: 'error' });
      } finally {
        inflight = false;
        if (getState().rev !== savedRev && getState().saveState !== 'error') schedule();
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 900);
    };
    saveNow.current = save;
    const unsub = subscribe(() => {
      const r = getState().rev;
      if (r !== seenRev) {
        seenRev = r;
        schedule();
      }
    });
    const flush = () => {
      const payload = savePayload();
      if (!payload || getState().rev === savedRev) return;
      savedRev = getState().rev;
      fetch('/api/projects', { method: 'PUT', keepalive: true, headers: apiHeaders(), body: JSON.stringify(payload) }).catch(() => {});
    };
    window.addEventListener('pagehide', flush);
    return () => {
      unsub();
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [status]);

  /* keyboard */
  useEffect(() => {
    if (status !== 'ready') return;
    const onKey = (e: KeyboardEvent) => {
      if (modal.current) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      const type = tag === 'INPUT' ? (el as HTMLInputElement).type : '';
      const typing = tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable || (tag === 'INPUT' && !['range', 'checkbox', 'color', 'file'].includes(type));
      if (typing) {
        if (e.key === 'Escape') el?.blur();
        return;
      }
      if (type === 'range' && e.key.startsWith('Arrow')) return;
      if ((tag === 'BUTTON' || tag === 'A') && (e.key === ' ' || e.key === 'Enter')) return;
      const st = getState();
      if (st.exporting) return;
      const fps = st.project?.fps ?? 30;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      let handled = true;

      if (mod) {
        if (key === 'z') (e.shiftKey ? redo() : undo()) || notify(e.shiftKey ? 'Nothing to redo' : 'Nothing to undo');
        else if (key === 'y') redo() || notify('Nothing to redo');
        else if (key === 'd') duplicateSelected();
        else if (key === 'a') selectAll();
        else if (key === 'k') splitAtPlayhead();
        else handled = false;
      } else if (key === ' ') engine.toggle();
      else if (key === 'ArrowLeft' || key === 'ArrowRight') {
        const dir = key === 'ArrowLeft' ? -1 : 1;
        if (e.altKey) nudgeSelected(dir * (e.shiftKey ? 10 : 1));
        else engine.step(dir * (e.shiftKey ? fps : 1));
      } else if (key === 'Home') {
        engine.pause();
        engine.seek(0);
      } else if (key === 'End') {
        engine.pause();
        engine.seek(engine.duration);
      } else if (key === 'Delete' || key === 'Backspace') deleteSelected(e.shiftKey);
      else if (key === 's') splitAtPlayhead();
      else if (key === 'm') addMarker();
      else if (key === 'n') {
        setState({ snapping: !st.snapping });
        notify(`Snapping ${st.snapping ? 'off' : 'on'}`);
      } else if (key === 'g') {
        setState({ guides: !st.guides });
        notify(`Alignment guides ${st.guides ? 'off' : 'on'}`);
      } else if (key === 'l') setState({ loop: !st.loop });
      else if (key === 'z' && e.shiftKey) fitTimeline();
      else if (key === '+' || key === '=') zoomTo(st.pps * 1.35);
      else if (key === '-' || key === '_') zoomTo(st.pps / 1.35);
      else if (key === '[') trimSelectedToPlayhead('start');
      else if (key === ']') trimSelectedToPlayhead('end');
      else if (key === '?') setKeysOpen(true);
      else if (key === 'Escape') setState({ selection: [] });
      else handled = false;

      if (handled) e.preventDefault();
    };
    // Pointer clicks should not leave focus parked on a button, or Space would press it again.
    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const a = document.activeElement;
      if (a instanceof HTMLButtonElement) a.blur();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerup', onUp);
    };
  }, [status]);

  if (status === 'loading') {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-ink">
        <Loader2 className="animate-spin text-tape" size={28} />
        <p className="font-display text-xl font-bold uppercase tracking-wider">Threading the timeline…</p>
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-ink px-6 text-center">
        <TriangleAlert className="text-miss" size={32} />
        <div>
          <p className="font-display text-2xl font-bold uppercase tracking-wide">Couldn’t open this project</p>
          <p className="mt-1 max-w-sm text-sm text-muted">{error}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-tape" onClick={() => setAttempt((a) => a + 1)}>
            Try again
          </button>
          <Link to="/projects" className="btn btn-line">
            All projects
          </Link>
        </div>
      </div>
    );
  }

  const overlays = (
    <>
      {exportOpen && <ExportDialog onClose={() => setExportOpen(false)} />}
      {keysOpen && <ShortcutsDialog onClose={() => setKeysOpen(false)} />}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none fixed left-1/2 z-[150] max-w-[90vw] -translate-x-1/2 rounded-full px-4 py-2 text-center text-sm font-semibold shadow-2xl ${
            desktop ? 'bottom-6' : 'bottom-16'
          } ${toast.tone === 'ok' ? 'bg-align text-ink' : toast.tone === 'warn' ? 'bg-miss text-ink' : 'bg-fg text-ink'}`}
        >
          {toast.msg}
        </div>
      )}
      {libDrag && (
        <div
          className="pointer-events-none fixed z-[160] flex items-center gap-1.5 rounded-md bg-tape px-2.5 py-1.5 text-xs font-bold text-tape-ink shadow-2xl"
          style={{ left: libDrag.x + 12, top: libDrag.y + 12 }}
        >
          <Film size={13} /> {libDrag.media.name}
        </div>
      )}
    </>
  );

  if (desktop) {
    return (
      <div className="flex h-dvh flex-col overflow-hidden bg-ink">
        <TopBar compact={false} onExport={() => { engine.pause(); setExportOpen(true); }} onShortcuts={() => setKeysOpen(true)} onRetrySave={() => saveNow.current()} />
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[270px] shrink-0 flex-col border-r border-line bg-panel xl:w-[310px]">
            <Tabs
              value={leftTab}
              onChange={setLeftTab}
              tabs={[
                { id: 'media', label: 'Library' },
                { id: 'titles', label: 'Titles' },
              ]}
            />
            <div className="min-h-0 flex-1">{leftTab === 'media' ? <MediaPanel /> : <TitlesPanel />}</div>
          </aside>
          <main className="min-w-0 flex-1">
            <Preview compact={false} />
          </main>
          <aside className="flex w-[290px] shrink-0 flex-col border-l border-line bg-panel xl:w-[330px]">
            <Tabs
              value={rightTab}
              onChange={(v) => setState({ rightTab: v })}
              tabs={[
                { id: 'inspect', label: 'Inspector' },
                { id: 'align', label: 'Alignment' },
              ]}
            />
            <div className="min-h-0 flex-1">{rightTab === 'inspect' ? <Inspector /> : <AlignmentPanel />}</div>
          </aside>
        </div>
        <div className="h-[40%] min-h-[270px] shrink-0">
          <Timeline compact={false} />
        </div>
        {overlays}
      </div>
    );
  }

  const sheetTabs: { id: Sheet; label: string; icon: typeof Film }[] = [
    { id: 'media', label: 'Library', icon: Film },
    { id: 'titles', label: 'Titles', icon: Type },
    { id: 'inspect', label: selCount ? 'Edit clip' : 'Project', icon: SlidersHorizontal },
    { id: 'align', label: 'Align', icon: Ruler },
  ];

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-ink">
      <TopBar compact onExport={() => { engine.pause(); setExportOpen(true); }} onShortcuts={() => setKeysOpen(true)} onRetrySave={() => saveNow.current()} />
      <div className="h-[36dvh] min-h-[200px] shrink-0">
        <Preview compact />
      </div>
      <div className="min-h-0 flex-1">
        <Timeline compact />
      </div>
      <nav className="flex h-14 shrink-0 border-t border-line bg-panel" aria-label="Editor panels">
        {sheetTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={sheet === t.id}
            onClick={() => setSheet(sheet === t.id ? null : t.id)}
            className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${sheet === t.id ? 'text-tape' : 'text-muted'}`}
          >
            <t.icon size={18} />
            {t.label}
          </button>
        ))}
      </nav>
      {sheet && (
        <div className="fixed inset-x-0 bottom-14 z-[90] flex h-[58dvh] flex-col rounded-t-2xl border-t border-line-strong bg-panel shadow-[0_-20px_50px_rgb(0_0_0/0.6)]">
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
            <h2 className="font-display text-lg font-bold uppercase tracking-wide">{sheetTabs.find((t) => t.id === sheet)?.label}</h2>
            <button type="button" className="icon-btn" aria-label="Close panel" onClick={() => setSheet(null)}>
              <X size={18} />
            </button>
          </div>
          <div className="min-h-0 flex-1">
            {sheet === 'media' && <MediaPanel onAdded={() => setSheet(null)} />}
            {sheet === 'titles' && <TitlesPanel onAdded={() => setSheet(null)} />}
            {sheet === 'inspect' && <Inspector />}
            {sheet === 'align' && <AlignmentPanel />}
          </div>
        </div>
      )}
      {overlays}
    </div>
  );
}
