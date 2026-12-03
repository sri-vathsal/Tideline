import { useSyncExternalStore } from 'react';
import type { MediaItem, TimelineDoc } from './types';
import type { SnapPoint } from './timelineOps';

export interface ProjectMeta {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  aspect: string;
}
export interface Toast {
  id: number;
  msg: string;
  tone: 'info' | 'ok' | 'warn';
}
export interface DragInfo {
  clipId: string;
  mode: 'move' | 'trim-l' | 'trim-r';
  guides: SnapPoint[];
  originStart: number;
  originEnd: number;
}
export interface LibDrag {
  media: MediaItem;
  x: number;
  y: number;
}

export interface EditorState {
  project: ProjectMeta | null;
  doc: TimelineDoc;
  media: MediaItem[];
  mediaById: Map<number, MediaItem>;
  selection: string[];
  pps: number;
  snapping: boolean;
  guides: boolean;
  loop: boolean;
  playing: boolean;
  exporting: boolean;
  liveIds: string[];
  past: TimelineDoc[];
  future: TimelineDoc[];
  rev: number;
  saveState: 'saved' | 'dirty' | 'saving' | 'error';
  drag: DragInfo | null;
  libDrag: LibDrag | null;
  rightTab: 'inspect' | 'align';
  toast: Toast | null;
}

const initial = (): EditorState => ({
  project: null,
  doc: { tracks: [], clips: [], markers: [] },
  media: [],
  mediaById: new Map(),
  selection: [],
  pps: 40,
  snapping: true,
  guides: true,
  loop: false,
  playing: false,
  exporting: false,
  liveIds: [],
  past: [],
  future: [],
  rev: 0,
  saveState: 'saved',
  drag: null,
  libDrag: null,
  rightTab: 'inspect',
  toast: null,
});

let state: EditorState = initial();
const listeners = new Set<() => void>();

export const getState = () => state;
export function setState(patch: Partial<EditorState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export function useEditor<T>(selector: (s: EditorState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}
export function resetStore() {
  state = initial();
  listeners.forEach((l) => l());
}

export function setMedia(media: MediaItem[]) {
  setState({ media, mediaById: new Map(media.map((m) => [m.id, m])) });
}

/* ------------------------------------------------------------------ document + history */

const HISTORY = 80;
let lastKey = '';
lastKey = '';
let lastKeyAt = 0;
let gestureBase: TimelineDoc | null = null;

export function commit(
  next: TimelineDoc | ((d: TimelineDoc) => TimelineDoc),
  opts: { history?: boolean; key?: string } = {},
) {
  const prev = state.doc;
  const doc = typeof next === 'function' ? next(prev) : next;
  if (doc === prev) return;
  let { past, future } = state;
  if (opts.history !== false) {
    const now = Date.now();
    const coalesce = !!opts.key && opts.key === lastKey && now - lastKeyAt < 900;
    if (!coalesce) past = [...past.slice(-(HISTORY - 1)), prev];
    lastKey = opts.key || '';
    lastKeyAt = now;
    future = [];
  }
  setState({ doc, past, future, rev: state.rev + 1, saveState: 'dirty' });
}

/** Start of a drag: remember the document so the whole gesture becomes one undo step. */
export function beginGesture() {
  gestureBase = state.doc;
}
export function endGesture() {
  if (gestureBase && gestureBase !== state.doc) {
    setState({ past: [...state.past.slice(-(HISTORY - 1)), gestureBase], future: [] });
  }
  gestureBase = null;
  lastKey = '';
}

function liveSelection(doc: TimelineDoc) {
  const ids = new Set(doc.clips.map((c) => c.id));
  return state.selection.filter((id) => ids.has(id));
}

export function undo() {
  const { past } = state;
  if (!past.length) return false;
  const doc = past[past.length - 1];
  lastKey = '';
  setState({
    doc,
    past: past.slice(0, -1),
    future: [state.doc, ...state.future],
    rev: state.rev + 1,
    saveState: 'dirty',
    selection: liveSelection(doc),
  });
  return true;
}

export function redo() {
  const { future } = state;
  if (!future.length) return false;
  const doc = future[0];
  lastKey = '';
  setState({
    doc,
    past: [...state.past, state.doc],
    future: future.slice(1),
    rev: state.rev + 1,
    saveState: 'dirty',
    selection: liveSelection(doc),
  });
  return true;
}

export function setProject(patch: Partial<ProjectMeta>) {
  if (!state.project) return;
  setState({ project: { ...state.project, ...patch }, rev: state.rev + 1, saveState: 'dirty' });
}
