import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Download, Keyboard, Loader2, Redo2, TriangleAlert, Undo2 } from 'lucide-react';
import { redo, setProject, undo, useEditor } from '../../lib/store';
import { notify } from '../../lib/actions';
import { IconBtn } from '../ui';

export default function TopBar({
  compact,
  onExport,
  onShortcuts,
  onRetrySave,
}: {
  compact: boolean;
  onExport: () => void;
  onShortcuts: () => void;
  onRetrySave: () => void;
}) {
  const project = useEditor((s) => s.project)!;
  const saveState = useEditor((s) => s.saveState);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const hasClips = useEditor((s) => s.doc.clips.length > 0);
  const exporting = useEditor((s) => s.exporting);
  const [name, setName] = useState(project.name);
  useEffect(() => setName(project.name), [project.name]);

  const commitName = () => {
    const next = name.trim();
    if (!next) {
      setName(project.name);
      notify('A project needs a name', 'warn');
      return;
    }
    if (next !== project.name) setProject({ name: next.slice(0, 80) });
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line bg-panel px-2 sm:gap-2 sm:px-3">
      <Link to="/projects" className="icon-btn" title="Back to projects" aria-label="Back to projects">
        <ArrowLeft size={18} />
      </Link>
      <svg className="hidden shrink-0 sm:block" width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="#ffc92e" />
        <path d="M6 9v6M11 9v4M16 9v14M21 9v4M26 9v6" stroke="#191300" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M12.5 25.5h7L16 21z" fill="#191300" />
      </svg>
      <input
        aria-label="Project name"
        className="h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold text-fg hover:border-line focus:border-tape focus:outline-none sm:max-w-xs"
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        onBlur={commitName}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      {!compact && (
        <span className="hidden rounded-md border border-line px-2 py-1 font-mono text-[11px] text-muted md:inline">
          {project.width}×{project.height} · {project.fps} fps
        </span>
      )}

      <div className="ml-auto flex items-center gap-1">
        {saveState === 'error' ? (
          <button
            type="button"
            onClick={onRetrySave}
            className="flex h-8 items-center gap-1.5 rounded-md bg-miss/15 px-2.5 text-xs font-semibold text-miss hover:bg-miss/25"
          >
            <TriangleAlert size={14} />
            <span className="hidden sm:inline">Save failed ·</span> Retry
          </button>
        ) : (
          <span
            className="flex h-8 items-center gap-1.5 px-1.5 text-xs text-muted"
            role="status"
            aria-live="polite"
            title={saveState === 'saved' ? 'All changes saved' : 'Saving changes'}
          >
            {saveState === 'saved' ? <Check size={14} className="text-align" /> : <Loader2 size={14} className="animate-spin" />}
            <span className="hidden sm:inline">{saveState === 'saved' ? 'Saved' : 'Saving…'}</span>
          </span>
        )}
        <IconBtn label="Undo (Ctrl/⌘ Z)" disabled={!canUndo || exporting} onClick={() => undo()}>
          <Undo2 size={17} />
        </IconBtn>
        <IconBtn label="Redo (Ctrl/⌘ Shift Z)" disabled={!canRedo || exporting} onClick={() => redo()}>
          <Redo2 size={17} />
        </IconBtn>
        {!compact && (
          <IconBtn label="Keyboard shortcuts (?)" onClick={onShortcuts}>
            <Keyboard size={17} />
          </IconBtn>
        )}
        <button type="button" className="btn btn-tape ml-1 h-8 px-3" onClick={onExport} disabled={!hasClips}>
          <Download size={15} />
          Export
        </button>
      </div>
    </header>
  );
}
