import { addSolidClip, addTextClip } from '../../lib/actions';
import { MATTES, TEXT_PRESETS } from '../../lib/presets';

export default function TitlesPanel({ onAdded }: { onAdded?: () => void }) {
  return (
    <div className="thin-scroll h-full overflow-y-auto p-3">
      <h3 className="label mb-2">Titles</h3>
      <div className="grid grid-cols-2 gap-2.5">
        {TEXT_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              addTextClip(p);
              onAdded?.();
            }}
            className="group overflow-hidden rounded-lg border border-line bg-raised text-left transition-colors hover:border-tape"
          >
            <div className="flex aspect-video items-center justify-center overflow-hidden bg-black px-2">
              <span
                className="max-w-full truncate rounded-sm px-1.5 py-0.5 leading-tight"
                style={{
                  fontFamily: `"${p.text.font}", sans-serif`,
                  fontWeight: p.text.weight,
                  fontSize: Math.max(11, Math.min(30, (p.text.size ?? 96) / 6)),
                  color: p.text.color ?? '#ffffff',
                  background: p.text.bg || 'transparent',
                  textTransform: p.text.uppercase ? 'uppercase' : 'none',
                  letterSpacing: `${p.text.spacing ?? 0}em`,
                }}
              >
                {p.text.content.split('\n')[0]}
              </span>
            </div>
            <div className="px-2 py-1.5 text-xs font-semibold text-fg">{p.label}</div>
          </button>
        ))}
      </div>

      <h3 className="label mb-2 mt-5">Colour mattes</h3>
      <div className="grid grid-cols-3 gap-2">
        {MATTES.map((m) => (
          <button
            key={m.color}
            type="button"
            onClick={() => {
              addSolidClip(m.label, m.color);
              onAdded?.();
            }}
            className="overflow-hidden rounded-lg border border-line bg-raised text-left transition-colors hover:border-tape"
          >
            <div className="h-10" style={{ background: m.color }} />
            <div className="px-2 py-1 text-[11px] font-semibold text-fg">{m.label}</div>
          </button>
        ))}
      </div>
      <p className="mt-4 text-[11px] leading-snug text-muted">
        Titles and mattes land at the playhead on the first free video track. Drag them in the preview to reposition — they snap to the frame centre.
      </p>
    </div>
  );
}
