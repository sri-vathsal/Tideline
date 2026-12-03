import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  CloudUpload,
  Download,
  Flag,
  Gauge,
  Keyboard,
  Layers,
  Loader2,
  Magnet,
  MonitorPlay,
  Palette,
  Ruler,
  Save,
  Scissors,
  TriangleAlert,
  Type,
  Undo2,
} from 'lucide-react';
import { api } from '../lib/api';
import type { ProjectRow } from '../lib/types';
import { Logo } from '../components/ui';
import { SHORTCUTS } from '../components/editor/ShortcutsDialog';

const FEATURES = [
  { icon: Layers, title: 'Multi-track timeline', text: 'Stack video, stills, titles and audio on as many tracks as the cut needs. Drag between tracks, trim either edge, split at the playhead.' },
  { icon: Magnet, title: 'Frame-accurate snapping', text: 'Clip edges snap to other edges, the playhead and markers. Hold Ctrl/⌘ to slip past a snap for one move.' },
  { icon: MonitorPlay, title: 'Real-time preview', text: 'Every track composited live on a canvas, locked to the timeline clock. Step frame by frame or loop a section.' },
  { icon: Type, title: 'Titles that move', text: 'Eight title styles, eight typefaces, plates, shadows and entrances — rise, pop, fade or typewriter.' },
  { icon: Palette, title: 'Colour and looks', text: 'Brightness, contrast, saturation, hue, sepia and blur per clip, plus one-tap looks like Noir, Faded and Punch.' },
  { icon: Gauge, title: 'Speed, fades and moves', text: 'Retime from 0.25× to 4×, fade picture and sound in or out, add a slow push-in or pan to any shot.' },
  { icon: CloudUpload, title: 'Your media, plus stock', text: 'Upload video, images and audio up to 50 MB each, or start with the bundled clips, stills, music and effects.' },
  { icon: Flag, title: 'Markers', text: 'Drop coloured, named markers on the ruler. Clips snap to them, and one click jumps the playhead there.' },
  { icon: Undo2, title: 'Undo everything', text: 'Eighty steps of history. A whole drag is one step, so undo always lands where you expect.' },
  { icon: Save, title: 'Autosave', text: 'Each change is written to the database a moment after you make it. Close the tab; the cut is still there.' },
  { icon: Keyboard, title: 'Keyboard first', text: 'Space, S, brackets, arrows, nudge keys. The whole edit can happen without touching a menu.' },
  { icon: Download, title: 'Export in the browser', text: 'Render the timeline to a video file at up to 1080p, picture and sound, without uploading anything.' },
];

function HeroTimeline() {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line-strong bg-panel shadow-[0_40px_120px_rgb(0_0_0/0.6)]" aria-hidden="true">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="font-mono text-xs font-bold text-tape">00:03:00</span>
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted">live alignment</span>
      </div>
      <div className="relative px-4 pb-5 pt-9">
        {/* ruler */}
        <div className="mb-2 flex h-5 items-end justify-between border-b border-line-strong font-mono text-[9px] text-muted">
          {['00:00', '00:02', '00:04', '00:06', '00:08'].map((t) => (
            <span key={t} className="border-l border-faint pl-1 leading-4">
              {t}
            </span>
          ))}
        </div>
        <div className="relative space-y-1.5">
          {/* titles track: the clip that slides and snaps */}
          <div className="relative h-11 rounded-md bg-well">
            <div className="demo-slide absolute inset-y-1 left-[34%] w-[30%]">
              <div className="h-full rounded-md bg-clip-text px-2 py-1 shadow-[inset_0_0_0_2px_var(--color-tape)]">
                <span className="block truncate text-[10px] font-bold text-white">Title</span>
              </div>
              <div className="absolute -top-8 left-0 whitespace-nowrap">
                <span className="demo-miss absolute left-0 top-0 rounded bg-miss px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">14f late</span>
                <span className="demo-guide absolute left-0 top-0 flex items-center gap-1 rounded bg-align px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">
                  <span className="h-1.5 w-1.5 rotate-45 bg-ink" /> ALIGNED · Waves start
                </span>
              </div>
            </div>
          </div>
          <div className="relative h-11 rounded-md bg-well">
            <div className="absolute inset-y-1 left-[4%] w-[30%] rounded-md bg-clip-video px-2 py-1 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]">
              <span className="block truncate text-[10px] font-bold text-white">Coastline</span>
            </div>
            <div className="absolute inset-y-1 left-[34%] w-[54%] rounded-md bg-clip-image px-2 py-1 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]">
              <span className="block truncate text-[10px] font-bold text-white">Waves</span>
            </div>
          </div>
          <div className="relative h-9 rounded-md bg-well">
            <div className="absolute inset-y-1 left-[4%] flex w-[84%] items-center gap-px overflow-hidden rounded-md bg-clip-audio px-2 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]">
              {Array.from({ length: 64 }, (_, i) => (
                <span key={i} className="w-full rounded-full bg-white/70" style={{ height: `${22 + Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.23)) * 70}%` }} />
              ))}
            </div>
          </div>
          {/* snap guide */}
          <div className="demo-guide absolute -bottom-2 -top-7 left-[34%] w-0.5 -translate-x-px bg-align shadow-[0_0_14px_var(--color-align)]" />
        </div>
      </div>
    </div>
  );
}

export default function Landing() {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Tapeline — browser video editor with live clip alignment';
  }, []);

  // Routes live in the URL hash, so in-page jumps scroll instead of navigating.
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const openDemo = async () => {
    setBusy(true);
    setError('');
    try {
      const list = await api<ProjectRow[]>('/api/projects');
      const tpl = list.find((p) => p.is_template);
      if (!tpl) throw new Error('The demo project is missing. Create a blank project instead.');
      const mine = list.find((p) => !p.is_template && p.name === tpl.name);
      const target = mine ?? (await api<ProjectRow>('/api/projects', { method: 'POST', body: { from_id: tpl.id, name: tpl.name } }));
      nav(`/edit/${target.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the demo');
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-ink text-fg">
      <header className="sticky top-0 z-50 border-b border-line bg-ink/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" aria-label="Tapeline home">
            <Logo />
          </Link>
          <nav className="flex items-center gap-1 sm:gap-2">
            <button type="button" onClick={() => jump('features')} className="hidden h-9 items-center rounded-md px-3 text-sm font-semibold text-muted hover:text-fg sm:flex">
              Features
            </button>
            <button type="button" onClick={() => jump('alignment')} className="hidden h-9 items-center rounded-md px-3 text-sm font-semibold text-muted hover:text-fg sm:flex">
              Alignment
            </button>
            <button type="button" onClick={() => jump('keys')} className="hidden h-9 items-center rounded-md px-3 text-sm font-semibold text-muted hover:text-fg md:flex">
              Shortcuts
            </button>
            <Link to="/projects" className="btn btn-tape">
              Open studio
            </Link>
          </nav>
        </div>
      </header>

      {/* hero */}
      <section className="grid-paper relative overflow-hidden border-b border-line">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-tape/10 blur-3xl" />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_1fr] lg:py-24">
          <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: 'easeOut' }}>
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-line-strong px-3 py-1 font-mono text-[11px] uppercase tracking-widest text-muted">
              <span className="h-1.5 w-1.5 rotate-45 bg-align" /> Video editor · runs in the browser
            </p>
            <h1 className="font-display text-[clamp(3.4rem,11vw,7.5rem)] font-black uppercase leading-[0.86] tracking-tight">
              Cut it.
              <br />
              <span className="text-tape">Line it up.</span>
              <br />
              Ship it.
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-muted sm:text-lg">
              Tapeline is a multi-track video editor that shows you, live, exactly where every clip sits against the others — in, out, length and gap, measured to the frame while you drag.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-tape h-12 px-6 text-base" onClick={openDemo} disabled={busy}>
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Scissors size={18} />} Open the demo cut
              </button>
              <Link to="/projects" className="btn btn-line h-12 px-6 text-base">
                Start a blank project <ArrowRight size={17} />
              </Link>
            </div>
            {error && (
              <p className="mt-4 flex items-center gap-2 text-sm text-miss" role="alert">
                <TriangleAlert size={15} className="shrink-0" /> {error}
              </p>
            )}
            <p className="mt-5 text-xs text-muted">No sign-up. Projects save to this browser’s workspace.</p>
          </motion.div>
          <motion.div initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.15, ease: 'easeOut' }}>
            <HeroTimeline />
          </motion.div>
        </div>
        <div className="tape-ticks h-7 bg-tape" aria-hidden="true" />
      </section>

      {/* alignment */}
      <section id="alignment" className="border-b border-line">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <p className="label mb-3 text-align">The part other editors hide</p>
          <h2 className="max-w-3xl font-display text-4xl font-black uppercase leading-[0.95] tracking-tight sm:text-6xl">See the alignment while it happens</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {[
              {
                icon: Ruler,
                title: 'A readout that follows the clip',
                text: 'While you move or trim, a panel rides along showing in, out, length and how far you have shifted — plus the gap to the clip on either side, drawn as a measure in the lane.',
                tag: 'IN 00:03:00 · OUT 00:09:00 · Δ +12f',
                tone: 'bg-tape text-tape-ink',
              },
              {
                icon: Magnet,
                title: 'Guides that light up on contact',
                text: 'The moment an edge meets another clip’s edge, the playhead or a marker, a line drops through every track and names what it met.',
                tag: '◆ ALIGNED · Waves · start',
                tone: 'bg-align text-ink',
              },
              {
                icon: TriangleAlert,
                title: 'Near misses, caught',
                text: 'An alignment lane above the tracks flags edges that land a few frames apart. Open the list and fix each one with a single Move or Trim.',
                tag: 'Light leak start · 3f early',
                tone: 'bg-miss text-ink',
              },
            ].map((c) => (
              <article key={c.title} className="flex flex-col rounded-2xl border border-line bg-panel p-6">
                <c.icon size={22} className="text-fg" />
                <h3 className="mt-4 font-display text-2xl font-bold uppercase leading-tight tracking-wide">{c.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-muted">{c.text}</p>
                <span className={`mt-5 self-start rounded px-2 py-1 font-mono text-[11px] font-bold ${c.tone}`}>{c.tag}</span>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* features */}
      <section id="features" className="border-b border-line bg-well">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <p className="label mb-3">Everything on the bench</p>
          <h2 className="max-w-3xl font-display text-4xl font-black uppercase leading-[0.95] tracking-tight sm:text-6xl">Twelve tools, one tab</h2>
          <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="bg-panel p-6">
                <f.icon size={20} className="text-tape" />
                <h3 className="mt-3 text-base font-bold text-fg">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* shortcuts */}
      <section id="keys" className="border-b border-line">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <p className="label mb-3">Hands on the keys</p>
          <h2 className="max-w-3xl font-display text-4xl font-black uppercase leading-[0.95] tracking-tight sm:text-6xl">The whole cut from the keyboard</h2>
          <div className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {SHORTCUTS.map((g) => (
              <div key={g.group}>
                <h3 className="label mb-3">{g.group}</h3>
                <dl className="space-y-2">
                  {g.items.map(([keys, what]) => (
                    <div key={keys} className="flex items-center justify-between gap-3 text-sm">
                      <dt className="text-fg">{what}</dt>
                      <dd className="shrink-0 rounded-md border border-line-strong bg-well px-1.5 py-0.5 font-mono text-[11px] text-tape">{keys}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* cta */}
      <section className="bg-tape text-tape-ink">
        <div className="tape-ticks h-7" aria-hidden="true" />
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-14 sm:px-6 sm:py-20 md:flex-row md:items-end md:justify-between">
          <h2 className="font-display text-5xl font-black uppercase leading-[0.9] tracking-tight sm:text-7xl">
            Measure twice.
            <br />
            Cut once.
          </h2>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn h-12 bg-tape-ink px-6 text-base text-tape hover:bg-black" onClick={openDemo} disabled={busy}>
              {busy ? <Loader2 size={18} className="animate-spin" /> : <Scissors size={18} />} Open the demo cut
            </button>
            <Link to="/projects" className="btn h-12 border-tape-ink px-6 text-base text-tape-ink hover:bg-tape-ink/10">
              Your projects
            </Link>
          </div>
        </div>
      </section>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-8 text-xs text-muted sm:px-6">
        <Logo small />
        <p>Stock footage from Pexels. Rendering happens on your device.</p>
      </footer>
    </div>
  );
}
