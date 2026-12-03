import { AlignCenter, AlignLeft, AlignRight, Copy, Film, Image as ImageIcon, Music, Scissors, Square, Trash2, Type } from 'lucide-react';
import { engine } from '../../lib/engine';
import {
  alignSelection,
  deleteSelected,
  duplicateSelected,
  patchClips,
  patchText,
  setClipDuration,
  setClipSpeed,
  setClipStart,
  splitAtPlayhead,
} from '../../lib/actions';
import { ASPECTS, BLENDS, FONTS, FPS_OPTIONS, LOOKS, MOTIONS, TEXT_ANIMS } from '../../lib/presets';
import { setProject, useEditor } from '../../lib/store';
import { clipEnd, docDuration } from '../../lib/timelineOps';
import { span, tc } from '../../lib/time';
import type { BlendMode, Clip, Motion, TextAnim } from '../../lib/types';
import { NumField, Section, Seg, Slider } from '../ui';

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-3 py-0.5 text-left text-xs text-fg">
      <span>{label}</span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-tape' : 'bg-line-strong'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-ink transition-[left] ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const KIND = {
  video: { icon: Film, label: 'Video clip' },
  image: { icon: ImageIcon, label: 'Still image' },
  audio: { icon: Music, label: 'Audio clip' },
  text: { icon: Type, label: 'Title' },
  solid: { icon: Square, label: 'Colour matte' },
} as const;

function ProjectSettings() {
  const project = useEditor((s) => s.project)!;
  const doc = useEditor((s) => s.doc);
  const total = docDuration(doc);
  return (
    <>
      <Section title="Project">
        <p className="text-xs leading-relaxed text-muted">Nothing selected. Click a clip on the timeline to edit it, or adjust the canvas below.</p>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['Length', span(total, project.fps)],
            ['Clips', String(doc.clips.length)],
            ['Tracks', String(doc.tracks.length)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-line bg-well py-2">
              <div className="font-mono text-sm font-bold text-fg">{v}</div>
              <div className="text-[10px] uppercase tracking-wider text-muted">{k}</div>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Frame">
        <div className="grid grid-cols-2 gap-2">
          {ASPECTS.map((a) => {
            const on = project.aspect === a.id;
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={on}
                onClick={() => setProject({ aspect: a.id, width: a.w, height: a.h })}
                className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${on ? 'border-tape bg-tape/10' : 'border-line bg-well hover:border-line-strong'}`}
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center">
                  <span className={`block rounded-[2px] border-2 ${on ? 'border-tape' : 'border-muted'}`} style={{ width: a.w >= a.h ? 24 : (24 * a.w) / a.h, height: a.h >= a.w ? 24 : (24 * a.h) / a.w }} />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-fg">{a.id}</span>
                  <span className="block truncate text-[10px] text-muted">{a.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Frame rate</span>
          <select className="field" value={project.fps} onChange={(e) => setProject({ fps: Number(e.target.value) })}>
            {FPS_OPTIONS.map((f) => (
              <option key={f} value={f}>
                {f} fps
              </option>
            ))}
          </select>
        </label>
      </Section>
    </>
  );
}

function MultiSelection({ count }: { count: number }) {
  return (
    <Section title={`${count} clips selected`}>
      <p className="text-xs leading-relaxed text-muted">Drag any of them to move the group together, or line them up:</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn btn-line" onClick={() => alignSelection('start')}>
          Align starts
        </button>
        <button type="button" className="btn btn-line" onClick={() => alignSelection('end')}>
          Align ends
        </button>
        <button type="button" className="btn btn-line" onClick={duplicateSelected}>
          <Copy size={14} /> Duplicate
        </button>
        <button type="button" className="btn btn-line text-miss" onClick={() => deleteSelected(false)}>
          <Trash2 size={14} /> Delete
        </button>
      </div>
    </Section>
  );
}

function ClipInspector({ clip }: { clip: Clip }) {
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const trackName = useEditor((s) => s.doc.tracks.find((t) => t.id === clip.trackId)?.name ?? '');
  const locked = useEditor((s) => !!s.doc.tracks.find((t) => t.id === clip.trackId)?.locked);
  const set = (patch: Partial<Clip>, key: string) => patchClips([clip.id], patch, `${clip.id}:${key}`);
  const visual = clip.kind !== 'audio';
  const sourced = clip.kind === 'video' || clip.kind === 'audio';
  const picture = clip.kind === 'video' || clip.kind === 'image';
  const maxFade = Math.max(0.1, Math.min(5, clip.duration));
  const K = KIND[clip.kind];
  const t = clip.text;

  return (
    <fieldset disabled={locked} className="min-w-0 disabled:opacity-60">
      <Section title={K.label} action={<span className="truncate font-mono text-[10px] text-muted">{trackName}</span>}>
        {locked && <p className="rounded-md bg-tape/10 px-2.5 py-2 text-xs text-tape">This track is locked. Unlock it to edit the clip.</p>}
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Name</span>
          <input className="field" value={clip.name} maxLength={80} onChange={(e) => set({ name: e.target.value }, 'name')} />
        </label>
      </Section>

      <Section title="Timing">
        <div className="grid grid-cols-2 gap-2">
          <NumField label="Start (s)" value={clip.start} step={1 / fps} min={0} onCommit={(v) => setClipStart(clip.id, v)} />
          <NumField label="Length (s)" value={clip.duration} step={1 / fps} min={1 / fps} onCommit={(v) => setClipDuration(clip.id, v)} />
        </div>
        <div className="flex items-center justify-between rounded-md border border-line bg-well px-2.5 py-1.5 font-mono text-[11px] tabular-nums">
          <span className="text-muted">IN</span>
          <span className="font-bold text-fg">{tc(clip.start, fps)}</span>
          <span className="text-faint">→</span>
          <span className="text-muted">OUT</span>
          <span className="font-bold text-fg">{tc(clipEnd(clip), fps)}</span>
        </div>
        {sourced && (
          <Slider label="Speed" value={clip.speed} min={0.25} max={4} step={0.05} def={1} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => setClipSpeed(clip.id, v)} />
        )}
      </Section>

      {t && (
        <Section title="Text">
          <textarea className="field" rows={3} aria-label="Text content" value={t.content} onChange={(e) => patchText(clip.id, { content: e.target.value }, `${clip.id}:content`)} />
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="block min-w-0">
              <span className="mb-1 block text-xs text-muted">Font</span>
              <select className="field" value={t.font} style={{ fontFamily: `"${t.font}"` }} onChange={(e) => patchText(clip.id, { font: e.target.value })}>
                {FONTS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">Colour</span>
              <input type="color" aria-label="Text colour" className="h-[2.1rem] w-12 cursor-pointer rounded-md border border-line bg-well p-0.5" value={t.color} onChange={(e) => patchText(clip.id, { color: e.target.value }, `${clip.id}:tcolor`)} />
            </label>
          </div>
          <Slider label="Size" value={t.size} min={16} max={400} step={1} format={(v) => `${Math.round(v)}`} onChange={(v) => patchText(clip.id, { size: v }, `${clip.id}:size`)} />
          <div className="grid grid-cols-2 gap-2">
            <Seg
              label="Weight"
              value={String(t.weight)}
              options={[
                { id: '400', label: 'Reg' },
                { id: '700', label: 'Bold' },
                { id: '900', label: 'Black' },
              ]}
              onChange={(v) => patchText(clip.id, { weight: Number(v) })}
            />
            <Seg
              label="Alignment"
              value={t.align}
              options={[
                { id: 'left', label: <AlignLeft size={14} />, title: 'Align left' },
                { id: 'center', label: <AlignCenter size={14} />, title: 'Align centre' },
                { id: 'right', label: <AlignRight size={14} />, title: 'Align right' },
              ]}
              onChange={(v) => patchText(clip.id, { align: v })}
            />
          </div>
          <Slider label="Letter spacing" value={t.spacing} min={-0.05} max={0.5} step={0.005} def={0} format={(v) => `${v.toFixed(2)}em`} onChange={(v) => patchText(clip.id, { spacing: v }, `${clip.id}:spacing`)} />
          <label className="block">
            <span className="mb-1 block text-xs text-muted">Entrance</span>
            <select className="field" value={t.anim} onChange={(e) => patchText(clip.id, { anim: e.target.value as TextAnim })}>
              {TEXT_ANIMS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <Toggle label="Uppercase" checked={t.uppercase} onChange={(v) => patchText(clip.id, { uppercase: v })} />
          <Toggle label="Drop shadow" checked={t.shadow} onChange={(v) => patchText(clip.id, { shadow: v })} />
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <Toggle label="Background plate" checked={!!t.bg} onChange={(v) => patchText(clip.id, { bg: v ? '#000000' : '' })} />
            </div>
            {t.bg && (
              <input type="color" aria-label="Plate colour" className="h-7 w-10 cursor-pointer rounded-md border border-line bg-well p-0.5" value={t.bg} onChange={(e) => patchText(clip.id, { bg: e.target.value }, `${clip.id}:bg`)} />
            )}
          </div>
        </Section>
      )}

      {clip.kind === 'solid' && (
        <Section title="Matte">
          <label className="flex items-center justify-between text-xs text-muted">
            Colour
            <input type="color" className="h-8 w-14 cursor-pointer rounded-md border border-line bg-well p-0.5" value={clip.color} onChange={(e) => set({ color: e.target.value }, 'color')} />
          </label>
        </Section>
      )}

      {visual && (
        <Section
          title="Transform"
          action={
            <button type="button" className="text-[10px] font-semibold uppercase tracking-wider text-tape hover:underline" onClick={() => patchClips([clip.id], { x: 0, y: 0, scale: 1, rotation: 0, flip: false })}>
              Reset
            </button>
          }
        >
          <Slider label="Position X" value={clip.x} min={-100} max={100} step={0.5} def={0} format={(v) => `${v.toFixed(1)}%`} onChange={(v) => set({ x: v }, 'x')} />
          <Slider label="Position Y" value={clip.y} min={-100} max={100} step={0.5} def={0} format={(v) => `${v.toFixed(1)}%`} onChange={(v) => set({ y: v }, 'y')} />
          <Slider label="Scale" value={clip.scale} min={0.1} max={3} step={0.01} def={1} format={pct} onChange={(v) => set({ scale: v }, 'scale')} />
          <Slider label="Rotation" value={clip.rotation} min={-180} max={180} step={1} def={0} format={(v) => `${Math.round(v)}°`} onChange={(v) => set({ rotation: v }, 'rot')} />
          <Slider label="Opacity" value={clip.opacity} min={0} max={1} step={0.01} def={1} format={pct} onChange={(v) => set({ opacity: v }, 'opacity')} />
          {picture && (
            <>
              <Seg
                label="Fit"
                value={clip.fit}
                options={[
                  { id: 'contain', label: 'Fit', title: 'Show the whole picture' },
                  { id: 'cover', label: 'Fill', title: 'Fill the frame, cropping edges' },
                ]}
                onChange={(v) => patchClips([clip.id], { fit: v })}
              />
              <Toggle label="Flip horizontally" checked={clip.flip} onChange={(v) => patchClips([clip.id], { flip: v })} />
              <label className="block">
                <span className="mb-1 block text-xs text-muted">Camera move</span>
                <select className="field" value={clip.motion} onChange={(e) => patchClips([clip.id], { motion: e.target.value as Motion })}>
                  {MOTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className="block">
            <span className="mb-1 block text-xs text-muted">Blend mode</span>
            <select className="field" value={clip.blend} onChange={(e) => patchClips([clip.id], { blend: e.target.value as BlendMode })}>
              {BLENDS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        </Section>
      )}

      <Section title="Fades">
        <Slider label="Fade in" value={Math.min(clip.fadeIn, maxFade)} min={0} max={maxFade} step={0.05} def={0} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => set({ fadeIn: v }, 'fi')} />
        <Slider label="Fade out" value={Math.min(clip.fadeOut, maxFade)} min={0} max={maxFade} step={0.05} def={0} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => set({ fadeOut: v }, 'fo')} />
      </Section>

      {sourced && (
        <Section title="Audio">
          <Slider label="Volume" value={clip.volume} min={0} max={2} step={0.01} def={1} format={pct} onChange={(v) => set({ volume: v }, 'vol')} />
          <Toggle label="Mute this clip" checked={clip.muted} onChange={(v) => patchClips([clip.id], { muted: v })} />
        </Section>
      )}

      {picture && (
        <Section title="Colour">
          <div className="flex flex-wrap gap-1.5">
            {LOOKS.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={clip.look === l.id}
                onClick={() => patchClips([clip.id], { ...l.v, look: l.id })}
                className={`h-7 rounded-full px-3 text-xs font-semibold transition-colors ${clip.look === l.id ? 'bg-tape text-tape-ink' : 'bg-raised text-fg hover:bg-hover'}`}
              >
                {l.label}
              </button>
            ))}
          </div>
          {!engine.filterSupported && <p className="rounded-md bg-miss/10 px-2.5 py-2 text-[11px] text-miss">This browser doesn’t support canvas filters, so colour changes won’t show here. Chrome, Edge and Firefox do.</p>}
          <Slider label="Brightness" value={clip.brightness} min={0.3} max={1.8} def={1} format={pct} onChange={(v) => set({ brightness: v, look: 'custom' }, 'br')} />
          <Slider label="Contrast" value={clip.contrast} min={0.3} max={1.8} def={1} format={pct} onChange={(v) => set({ contrast: v, look: 'custom' }, 'ct')} />
          <Slider label="Saturation" value={clip.saturation} min={0} max={2} def={1} format={pct} onChange={(v) => set({ saturation: v, look: 'custom' }, 'sat')} />
          <Slider label="Hue shift" value={clip.hue} min={-180} max={180} step={1} def={0} format={(v) => `${Math.round(v)}°`} onChange={(v) => set({ hue: v, look: 'custom' }, 'hue')} />
          <Slider label="Sepia" value={clip.sepia} min={0} max={1} def={0} format={pct} onChange={(v) => set({ sepia: v, look: 'custom' }, 'sep')} />
          <Slider label="Blur" value={clip.blur} min={0} max={12} step={0.1} def={0} format={(v) => `${v.toFixed(1)}px`} onChange={(v) => set({ blur: v, look: 'custom' }, 'blur')} />
        </Section>
      )}

      <div className="grid grid-cols-3 gap-2 p-4">
        <button type="button" className="btn btn-line px-2" onClick={splitAtPlayhead}>
          <Scissors size={14} /> Split
        </button>
        <button type="button" className="btn btn-line px-2" onClick={duplicateSelected}>
          <Copy size={14} /> Copy
        </button>
        <button type="button" className="btn btn-line px-2 text-miss" onClick={() => deleteSelected(false)}>
          <Trash2 size={14} /> Delete
        </button>
      </div>
    </fieldset>
  );
}

export default function Inspector() {
  const selection = useEditor((s) => s.selection);
  const clips = useEditor((s) => s.doc.clips);
  const clip = selection.length === 1 ? clips.find((c) => c.id === selection[0]) : undefined;
  return (
    <div className="thin-scroll h-full overflow-y-auto">
      {selection.length > 1 ? <MultiSelection count={selection.length} /> : clip ? <ClipInspector key={clip.id} clip={clip} /> : <ProjectSettings />}
    </div>
  );
}
