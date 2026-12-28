export type RGB = [number, number, number];
export const WHITE: RGB = [255, 255, 255];
export const BLACK: RGB = [0, 0, 0];

export const parse = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
export const hex = (c: RGB) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
export const blend = (a: RGB, b: RGB, t: number) => a.map((v, i) => v + (b[i] - v) * t) as RGB;
/** How bright a colour looks, from 0 to 1. */
export const luma = ([r, g, b]: RGB) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

/** Contrast ratio as defined by WCAG. */
function contrast(a: RGB, b: RGB) {
  const [x, y] = [a, b].map((c) => {
    const [r, g, bl] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  });
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const LIGHT: RGB = [244, 244, 246];
const DARK: RGB = [16, 17, 19];

/** Text colour and large-wordmark colour that suit a backdrop. */
export function theme(wall: string) {
  const w = parse(wall);
  const ink = contrast(w, LIGHT) >= contrast(w, DARK) ? LIGHT : DARK;
  return { '--wall': wall, '--ink': hex(ink), '--word': hex(blend(w, ink, 0.13)) };
}

const NAMES: [string, string][] = [
  ['Black', '#1a1b1e'], ['Charcoal', '#3a3c42'], ['Grey', '#8b8e94'], ['White', '#f1efea'], ['Cream', '#e6d9bd'],
  ['Beige', '#c6ab84'], ['Brown', '#6b4527'], ['Red', '#c12a1c'], ['Burgundy', '#651a28'], ['Orange', '#e0702a'],
  ['Yellow', '#ebc53a'], ['Olive', '#5d6136'], ['Green', '#2f7d46'], ['Teal', '#1f7f80'], ['Sky', '#7eb5e0'],
  ['Blue', '#2757b8'], ['Navy', '#1c2746'], ['Purple', '#67429c'], ['Pink', '#e795ae'],
];
export function nameOf(c: RGB) {
  // White cloth photographs as pale grey because of its folds.
  if (luma(c) > 0.66 && Math.max(...c) - Math.min(...c) < 20) return 'White';
  const distance = (h: string) => Math.hypot(...parse(h).map((v, i) => v - c[i]));
  return NAMES.reduce((a, b) => (distance(b[1]) < distance(a[1]) ? b : a))[0];
}
