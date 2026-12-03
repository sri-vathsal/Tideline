import { useMemo } from 'react';
import { ArrowLeftToLine, Check, MoveHorizontal, Scissors } from 'lucide-react';
import { engine } from '../../lib/engine';
import { alignEdge, alignSelection, closeGapBefore } from '../../lib/actions';
import { useEngineTime } from '../../lib/hooks';
import { setState, useEditor } from '../../lib/store';
import { analyze, clipEnd, neighbours } from '../../lib/timelineOps';
import { frameOf, span, tc } from '../../lib/time';
import { Section } from '../ui';
import { Toggle } from './Inspector';

export default function AlignmentPanel() {
  const doc = useEditor((s) => s.doc);
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const selection = useEditor((s) => s.selection);
  const snapping = useEditor((s) => s.snapping);
  const guides = useEditor((s) => s.guides);
  const t = useEngineTime(10);
  const analysis = useMemo(() => analyze(doc, fps, selection), [doc, fps, selection]);
  const clip = selection.length === 1 ? doc.clips.find((c) => c.id === selection[0]) : undefined;
  const goto = (time: number, ids?: string[]) => {
    engine.pause();
    engine.seek(time);
    if (ids) setState({ selection: ids });
  };

  const sel = useMemo(() => {
    if (!clip) return null;
    const { prev, next } = neighbours(doc, clip);
    const fs = frameOf(clip.start, fps);
    const fe = frameOf(clipEnd(clip), fps);
    const partners = (frame: number) =>
      analysis.aligned.find((g) => g.frame === frame)?.edges.filter((e) => e.clipId !== clip.id && e.trackId !== clip.trackId) ?? [];
    return {
      gapPrev: clip.start - (prev ? clipEnd(prev) : 0),
      gapNext: next ? next.start - clipEnd(clip) : null,
      prevName: prev?.name ?? 'timeline start',
      nextName: next?.name,
      atStart: partners(fs),
      atEnd: partners(fe),
    };
  }, [clip, doc, fps, analysis]);

  return (
    <div className="thin-scroll h-full overflow-y-auto">
      <Section title="Guides">
        <Toggle label="Snap clips to edges, playhead and markers" checked={snapping} onChange={(v) => setState({ snapping: v })} />
        <Toggle label="Show alignment lane, gaps and edge guides" checked={guides} onChange={(v) => setState({ guides: v })} />
        <p className="text-[11px] leading-snug text-muted">Hold Ctrl/⌘ while dragging to flip snapping for one move.</p>
      </Section>

      <Section title="At the playhead" action={<span className="font-mono text-[11px] font-bold text-tape">{tc(t, fps)}</span>}>
        <ul className="space-y-1.5" data-live-stack>
          {doc.tracks.map((tr) => {
            const c = doc.clips.find((x) => x.trackId === tr.id && t >= x.start && t < clipEnd(x) - 1e-6);
            const local = c ? t - c.start : 0;
            return (
              <li key={tr.id} className="rounded-md border border-line bg-well px-2.5 py-1.5">
                <div className="flex items-center gap-2 text-xs">
                  <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-sm font-mono text-[9px] font-bold text-white ${tr.kind === 'video' ? 'bg-clip-video' : 'bg-clip-audio'}`}>
                    {tr.kind === 'video' ? 'V' : 'A'}
                  </span>
                  <span className="w-14 shrink-0 truncate text-muted">{tr.name}</span>
                  {c ? (
                    <>
                      <button type="button" className="min-w-0 flex-1 truncate text-left font-semibold text-fg hover:text-tape" onClick={() => setState({ selection: [c.id] })}>
                        {c.name}
                      </button>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                        {tc(local, fps)} / {span(c.duration, fps)}
                      </span>
                    </>
                  ) : (
                    <span className="flex-1 text-faint">— empty —</span>
                  )}
                </div>
                {c && (
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line">
                    <div className="h-full bg-tape" style={{ width: `${Math.min(100, (local / c.duration) * 100)}%` }} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      {selection.length > 1 && (
        <Section title={`${selection.length} clips selected`}>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-line" onClick={() => alignSelection('start')}>
              Align starts
            </button>
            <button type="button" className="btn btn-line" onClick={() => alignSelection('end')}>
              Align ends
            </button>
          </div>
        </Section>
      )}

      {clip && sel && (
        <Section title="Selected clip">
          <p className="truncate text-sm font-semibold text-fg">{clip.name}</p>
          <div className="grid grid-cols-3 gap-2 text-center font-mono">
            {[
              ['IN', tc(clip.start, fps)],
              ['OUT', tc(clipEnd(clip), fps)],
              ['DUR', span(clip.duration, fps)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-md border border-line bg-well py-1.5">
                <div className="text-[9px] font-bold tracking-widest text-muted">{k}</div>
                <div className="text-xs font-bold tabular-nums text-fg">{v}</div>
              </div>
            ))}
          </div>
          <dl className="space-y-1 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="truncate text-muted">After {sel.prevName}</dt>
              <dd className={`shrink-0 font-mono ${frameOf(sel.gapPrev, fps) === 0 ? 'text-align' : 'text-fg'}`}>{frameOf(sel.gapPrev, fps) === 0 ? 'flush' : `${span(sel.gapPrev, fps)} gap`}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="truncate text-muted">{sel.nextName ? `Before ${sel.nextName}` : 'Nothing after it'}</dt>
              <dd className={`shrink-0 font-mono ${sel.gapNext != null && frameOf(sel.gapNext, fps) === 0 ? 'text-align' : 'text-fg'}`}>
                {sel.gapNext == null ? 'open' : frameOf(sel.gapNext, fps) === 0 ? 'flush' : `${span(sel.gapNext, fps)} gap`}
              </dd>
            </div>
          </dl>
          {(['start', 'end'] as const).map((which) => {
            const list = which === 'start' ? sel.atStart : sel.atEnd;
            return (
              <div key={which} className={`flex items-start gap-2 rounded-md px-2.5 py-1.5 text-xs ${list.length ? 'bg-align/10 text-align' : 'bg-well text-muted'}`}>
                <span className={`mt-1 h-1.5 w-1.5 shrink-0 rotate-45 ${list.length ? 'bg-align' : 'bg-faint'}`} />
                <span className="min-w-0">
                  <span className="font-semibold capitalize">{which}</span>{' '}
                  {list.length ? `lines up with ${list.map((e) => `${e.name} (${e.which})`).join(', ')}` : 'is not aligned with another track'}
                </span>
              </div>
            );
          })}
          <div className="grid grid-cols-1 gap-2">
            {frameOf(sel.gapPrev, fps) > 0 && (
              <button type="button" className="btn btn-line justify-start" onClick={() => closeGapBefore(clip.id)}>
                <ArrowLeftToLine size={14} /> Close the {span(sel.gapPrev, fps)} gap before it
              </button>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-line px-2" onClick={() => alignEdge(clip.id, 'start', engine.time, 'move')}>
                Start → playhead
              </button>
              <button type="button" className="btn btn-line px-2" onClick={() => alignEdge(clip.id, 'end', engine.time, 'move')}>
                End → playhead
              </button>
            </div>
          </div>
        </Section>
      )}

      <Section
        title="Near misses"
        action={
          <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${analysis.near.length ? 'bg-miss text-ink' : 'bg-align/20 text-align'}`}>{analysis.near.length}</span>
        }
      >
        <p className="text-[11px] leading-snug text-muted">Edges on different tracks that land within {analysis.window} frames of each other — usually a cut that was meant to line up.</p>
        {analysis.near.length === 0 ? (
          <div className="flex items-center gap-2 rounded-md bg-align/10 px-2.5 py-2 text-xs font-semibold text-align">
            <Check size={14} /> Every close edge is frame-accurate.
          </div>
        ) : (
          <ul className="space-y-2" data-near-list>
            {analysis.near.map((n) => (
              <li key={n.key} className="rounded-md border border-miss/40 bg-miss/5 p-2.5">
                <button type="button" className="block w-full text-left text-xs leading-snug text-fg" onClick={() => goto(n.b.time, [n.a.clipId])}>
                  <span className="font-semibold">{n.a.name}</span> {n.a.which} is{' '}
                  <span className="rounded-sm bg-miss px-1 font-mono text-[10px] font-bold text-ink">
                    {Math.abs(n.delta)}f {n.delta < 0 ? 'early' : 'late'}
                  </span>{' '}
                  against <span className="font-semibold">{n.b.name}</span> {n.b.which}
                  <span className="mt-0.5 block font-mono text-[10px] text-muted">
                    {tc(n.a.time, fps)} vs {tc(n.b.time, fps)}
                  </span>
                </button>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" className="btn btn-tape h-8 px-2" onClick={() => alignEdge(n.a.clipId, n.a.which, n.b.time, 'move')} title="Slide the whole clip so the edges meet">
                    <MoveHorizontal size={14} /> Move
                  </button>
                  <button type="button" className="btn btn-line h-8 px-2" onClick={() => alignEdge(n.a.clipId, n.a.which, n.b.time, 'trim')} title="Trim just this edge so it meets the other">
                    <Scissors size={14} /> Trim
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Aligned edit points" action={<span className="rounded-full bg-align/20 px-2 py-0.5 font-mono text-[10px] font-bold text-align">{analysis.aligned.length}</span>}>
        {analysis.aligned.length === 0 ? (
          <p className="text-xs text-muted">No edges line up across tracks yet. Drag a clip near another clip’s edge and it will snap.</p>
        ) : (
          <ul className="space-y-1">
            {analysis.aligned.map((g) => (
              <li key={g.frame}>
                <button type="button" className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-hover" onClick={() => goto(g.time)}>
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rotate-45 bg-align" />
                  <span className="shrink-0 font-mono font-bold tabular-nums text-align">{tc(g.time, fps)}</span>
                  <span className="min-w-0 text-muted">{g.edges.map((e) => `${e.name} ${e.which}`).join(' · ')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
