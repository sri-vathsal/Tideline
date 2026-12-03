export type TrackKind = 'video' | 'audio';
export type ClipKind = 'video' | 'image' | 'audio' | 'text' | 'solid';
export type BlendMode = 'source-over' | 'screen' | 'multiply' | 'overlay' | 'lighten' | 'soft-light';
export type Motion = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';
export type TextAnim = 'none' | 'fade' | 'rise' | 'pop' | 'type';

export interface Track {
  id: string;
  name: string;
  kind: TrackKind;
  muted: boolean;
  locked: boolean;
  hidden: boolean;
}

export interface TextProps {
  content: string;
  font: string;
  size: number;
  weight: number;
  color: string;
  align: 'left' | 'center' | 'right';
  bg: string;
  shadow: boolean;
  uppercase: boolean;
  spacing: number;
  anim: TextAnim;
}

export interface Clip {
  id: string;
  trackId: string;
  kind: ClipKind;
  mediaId: number | null;
  name: string;
  /** timeline position, seconds */
  start: number;
  duration: number;
  /** offset into the source, seconds */
  in: number;
  speed: number;
  volume: number;
  muted: boolean;
  opacity: number;
  fadeIn: number;
  fadeOut: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  fit: 'contain' | 'cover';
  flip: boolean;
  blend: BlendMode;
  motion: Motion;
  brightness: number;
  contrast: number;
  saturation: number;
  hue: number;
  blur: number;
  sepia: number;
  look: string;
  color: string;
  text: TextProps | null;
}

export interface Marker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface TimelineDoc {
  tracks: Track[];
  clips: Clip[];
  markers: Marker[];
}

export interface ProjectRow {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  aspect: string;
  duration: number;
  timeline: unknown;
  is_template: boolean;
  created_at: string;
  updated_at: string;
}

export interface MediaItem {
  id: number;
  name: string;
  kind: 'video' | 'image' | 'audio';
  url: string;
  thumb: string | null;
  duration: number;
  width: number;
  height: number;
  size_bytes: number;
  is_stock: boolean;
  created_at: string;
}
