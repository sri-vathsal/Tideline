import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg width={small ? 22 : 26} height={small ? 22 : 26} viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="#ffc92e" />
        <path d="M6 9v6M11 9v4M16 9v14M21 9v4M26 9v6" stroke="#191300" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M12.5 25.5h7L16 21z" fill="#191300" />
      </svg>
      <span className={`font-display font-black uppercase tracking-[0.06em] leading-none ${small ? 'text-lg' : 'text-2xl'}`}>
        Tapeline
      </span>
    </span>
  );
}

export function IconBtn({
  label,
  active,
  disabled,
  onClick,
  children,
  className = '',
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`icon-btn ${className}`}
      title={label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="label">{title}</h3>
        {action}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  def,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  def?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const changed = def !== undefined && Math.abs(value - def) > 1e-6;
  return (
    <label className="block">
      <span className="flex items-center justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className="flex items-center gap-2">
          {changed && (
            <button
              type="button"
              className="text-[10px] font-semibold uppercase tracking-wider text-tape hover:underline"
              onClick={(e) => {
                e.preventDefault();
                onChange(def!);
              }}
            >
              Reset
            </button>
          )}
          <span className="font-mono text-[11px] tabular-nums text-fg">{format ? format(value) : value.toFixed(2)}</span>
        </span>
      </span>
      <input
        type="range"
        className="rng"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg border border-line bg-well p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          title={o.title}
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors ${
            value === o.id ? 'bg-hover text-fg' : 'text-muted hover:text-fg'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Number input that commits on blur / Enter so half-typed values never reach the timeline. */
export function NumField({
  label,
  value,
  step = 0.1,
  min,
  max,
  suffix,
  digits = 2,
  onCommit,
}: {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  digits?: number;
  onCommit: (v: number) => void;
}) {
  const shown = Number(value.toFixed(digits)).toString();
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(shown);
    setBad(false);
  }, [shown]);
  const commit = () => {
    const v = Number(text);
    if (text.trim() === '' || !Number.isFinite(v) || (min !== undefined && v < min) || (max !== undefined && v > max)) {
      setBad(true);
      return;
    }
    setBad(false);
    if (Math.abs(v - value) > 1e-9) onCommit(v);
    else setText(shown);
  };
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs text-muted">{label}</span>
      <span className="relative block">
        <input
          type="number"
          inputMode="decimal"
          className="field font-mono tabular-nums"
          step={step}
          min={min}
          max={max}
          value={text}
          aria-invalid={bad}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        {suffix && <span className="pointer-events-none absolute right-7 top-1/2 -translate-y-1/2 text-[11px] text-muted">{suffix}</span>}
      </span>
      {bad && (
        <span className="mt-1 block text-[11px] text-miss">
          Enter a number{min !== undefined ? ` ≥ ${min}` : ''}
          {max !== undefined ? ` and ≤ ${max}` : ''}
        </span>
      )}
    </label>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide,
  locked,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  locked?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !locked) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, locked]);
  return (
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center bg-black/75 p-0 sm:items-center sm:p-6"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !locked) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`thin-scroll max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-line-strong bg-panel shadow-2xl sm:rounded-2xl ${
          wide ? 'sm:max-w-2xl' : 'sm:max-w-md'
        }`}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-panel px-5 py-3.5">
          <h2 className="font-display text-xl font-bold uppercase tracking-wide">{title}</h2>
          <IconBtn label="Close" onClick={onClose} disabled={locked}>
            <X size={18} />
          </IconBtn>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
