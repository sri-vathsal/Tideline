import type { BlendMode, Clip, Motion, TextAnim, TextProps } from './types';

export const FONTS = [
  'Big Shoulders Display',
  'Instrument Sans',
  'Instrument Serif',
  'Playfair Display',
  'Bebas Neue',
  'Archivo Black',
  'Caveat',
  'JetBrains Mono',
];

export const ASPECTS = [
  { id: '16:9', label: 'Landscape', w: 1920, h: 1080, hint: 'YouTube, web' },
  { id: '9:16', label: 'Vertical', w: 1080, h: 1920, hint: 'Reels, Shorts' },
  { id: '1:1', label: 'Square', w: 1080, h: 1080, hint: 'Feed posts' },
  { id: '4:5', label: 'Portrait', w: 1080, h: 1350, hint: 'Social feed' },
  { id: '21:9', label: 'Cinema', w: 2520, h: 1080, hint: 'Widescreen' },
];

export const FPS_OPTIONS = [24, 25, 30, 60];

type LookValues = Pick<Clip, 'brightness' | 'contrast' | 'saturation' | 'hue' | 'blur' | 'sepia'>;
const base: LookValues = { brightness: 1, contrast: 1, saturation: 1, hue: 0, blur: 0, sepia: 0 };

export const LOOKS: { id: string; label: string; v: LookValues }[] = [
  { id: 'none', label: 'Original', v: base },
  { id: 'noir', label: 'Noir', v: { ...base, saturation: 0, contrast: 1.3, brightness: 0.96 } },
  { id: 'warm', label: 'Warm', v: { ...base, sepia: 0.28, saturation: 1.15, brightness: 1.03 } },
  { id: 'faded', label: 'Faded', v: { ...base, contrast: 0.84, brightness: 1.1, saturation: 0.78 } },
  { id: 'punch', label: 'Punch', v: { ...base, contrast: 1.25, saturation: 1.4 } },
  { id: 'vintage', label: 'Vintage', v: { ...base, sepia: 0.5, contrast: 0.94, saturation: 0.85, brightness: 1.04 } },
  { id: 'dream', label: 'Dream', v: { ...base, blur: 1.4, brightness: 1.1, saturation: 1.2 } },
];

export const BLENDS: { id: BlendMode; label: string }[] = [
  { id: 'source-over', label: 'Normal' },
  { id: 'screen', label: 'Screen' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'lighten', label: 'Lighten' },
  { id: 'soft-light', label: 'Soft light' },
];

export const MOTIONS: { id: Motion; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'zoom-in', label: 'Push in' },
  { id: 'zoom-out', label: 'Pull out' },
  { id: 'pan-left', label: 'Pan left' },
  { id: 'pan-right', label: 'Pan right' },
];

export const TEXT_ANIMS: { id: TextAnim; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'fade', label: 'Fade' },
  { id: 'rise', label: 'Rise' },
  { id: 'pop', label: 'Pop' },
  { id: 'type', label: 'Typewriter' },
];

export interface TextPreset {
  id: string;
  label: string;
  x?: number;
  y?: number;
  duration?: number;
  text: Partial<TextProps> & { content: string };
}

export const TEXT_PRESETS: TextPreset[] = [
  {
    id: 'headline',
    label: 'Headline',
    text: { content: 'BIG HEADLINE', font: 'Big Shoulders Display', weight: 900, size: 170, uppercase: true, anim: 'rise' },
  },
  {
    id: 'lower-third',
    label: 'Lower third',
    x: -24,
    y: 34,
    text: { content: 'Name Surname', font: 'Instrument Sans', weight: 600, size: 48, color: '#191300', bg: '#ffc92e', shadow: false, anim: 'fade' },
  },
  {
    id: 'serif',
    label: 'Serif title',
    text: { content: 'A quiet title', font: 'Instrument Serif', weight: 400, size: 130, anim: 'fade' },
  },
  {
    id: 'subtitle',
    label: 'Subtitle',
    y: 38,
    text: { content: 'Subtitles go right here.', font: 'Instrument Sans', weight: 500, size: 42, bg: '#000000', shadow: false, anim: 'none' },
  },
  {
    id: 'poster',
    label: 'Poster',
    text: { content: 'POSTER', font: 'Bebas Neue', weight: 400, size: 260, uppercase: true, spacing: 0.04, anim: 'pop' },
  },
  {
    id: 'hand',
    label: 'Handwritten',
    text: { content: 'wish you were here', font: 'Caveat', weight: 700, size: 120, anim: 'type' },
  },
  {
    id: 'caption',
    label: 'Mono caption',
    x: -30,
    y: -40,
    text: { content: 'REC ● 00:00:01', font: 'JetBrains Mono', weight: 500, size: 34, uppercase: true, spacing: 0.08, anim: 'none' },
  },
  {
    id: 'quote',
    label: 'Pull quote',
    text: { content: '“Cut on the action,\nnot on the clock.”', font: 'Playfair Display', weight: 700, size: 78, anim: 'fade' },
  },
];

export const MATTES = [
  { label: 'Black', color: '#000000' },
  { label: 'Paper', color: '#ece8df' },
  { label: 'Tape', color: '#ffc92e' },
  { label: 'Coral', color: '#ff6259' },
  { label: 'Teal', color: '#1b8377' },
  { label: 'Navy', color: '#14233f' },
];

export const MARKER_COLORS = ['#ffc92e', '#46f0c4', '#ff6259', '#7db4ff', '#ece8df'];
