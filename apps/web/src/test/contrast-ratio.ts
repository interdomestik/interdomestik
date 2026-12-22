// WCAG 2.2 contrast of two HSL channel triples, as the design tokens store them.

export type Hsl = [number, number, number];

export function hslToRgb([h, s, l]: [number, number, number]): [number, number, number] {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

export function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(one: Hsl, other: Hsl): number {
  const a = luminance(hslToRgb(one));
  const b = luminance(hslToRgb(other));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
