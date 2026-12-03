import { Modal } from '../ui';

export const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  {
    group: 'Playback',
    items: [
      ['Space', 'Play / pause'],
      ['← →', 'Step one frame'],
      ['Shift ← →', 'Step one second'],
      ['Home / End', 'Jump to start / end'],
      ['L', 'Toggle loop'],
    ],
  },
  {
    group: 'Editing',
    items: [
      ['S', 'Split at playhead'],
      ['[  ]', 'Trim start / end to playhead'],
      ['Del', 'Delete selection'],
      ['Shift Del', 'Delete and close the gap'],
      ['Ctrl/⌘ D', 'Duplicate'],
      ['Ctrl/⌘ A', 'Select all clips'],
      ['Ctrl/⌘ Z', 'Undo'],
      ['Ctrl/⌘ Shift Z', 'Redo'],
    ],
  },
  {
    group: 'Alignment',
    items: [
      ['Alt ← →', 'Nudge selection one frame'],
      ['Alt Shift ← →', 'Nudge ten frames'],
      ['N', 'Toggle snapping'],
      ['G', 'Toggle alignment guides'],
      ['Ctrl/⌘ drag', 'Flip snapping for one move'],
      ['M', 'Add marker at playhead'],
    ],
  },
  {
    group: 'View',
    items: [
      ['+  −', 'Zoom timeline'],
      ['Ctrl/⌘ scroll', 'Zoom at the pointer'],
      ['Shift Z', 'Fit timeline to window'],
      ['Esc', 'Clear selection'],
      ['?', 'Open this list'],
    ],
  },
];

export default function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} wide>
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {SHORTCUTS.map((g) => (
          <div key={g.group}>
            <h3 className="label mb-2">{g.group}</h3>
            <dl className="space-y-1.5">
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
    </Modal>
  );
}
