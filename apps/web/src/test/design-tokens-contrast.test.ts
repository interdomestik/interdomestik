import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Read the shared stylesheet so changes to foundation token values affect the contrast assertions.
const CSS = readFileSync(
  path.resolve(__dirname, '../../../../packages/ui/src/globals.css'),
  'utf8'
);

const PRIMARY_TEXT = 7;
const TEXT = 4.5;
const NON_TEXT = 3;

type Pair = Readonly<{ fg: string; bg: string; min: number }>;

const PAIRS: readonly Pair[] = [
  { fg: 'foreground', bg: 'background', min: PRIMARY_TEXT },
  { fg: 'foreground', bg: 'surface', min: PRIMARY_TEXT },
  { fg: 'foreground', bg: 'surface-strong', min: PRIMARY_TEXT },
  { fg: 'muted-foreground', bg: 'background', min: TEXT },
  { fg: 'muted-foreground', bg: 'surface', min: TEXT },
  { fg: 'muted-foreground', bg: 'muted', min: TEXT },
  { fg: 'sidebar-foreground', bg: 'sidebar-background', min: TEXT },
  { fg: 'primary-foreground', bg: 'primary', min: TEXT },
  { fg: 'secondary-foreground', bg: 'secondary', min: TEXT },
  { fg: 'accent-foreground', bg: 'accent', min: TEXT },
  { fg: 'success-foreground', bg: 'success', min: TEXT },
  { fg: 'warning-foreground', bg: 'warning', min: TEXT },
  { fg: 'destructive-foreground', bg: 'destructive', min: TEXT },
  { fg: 'info-foreground', bg: 'info', min: TEXT },
  { fg: 'success-soft-foreground', bg: 'success-soft', min: TEXT },
  { fg: 'warning-soft-foreground', bg: 'warning-soft', min: TEXT },
  { fg: 'destructive-soft-foreground', bg: 'destructive-soft', min: TEXT },
  { fg: 'info-soft-foreground', bg: 'info-soft', min: TEXT },
  { fg: 'border-strong', bg: 'surface', min: NON_TEXT },
  { fg: 'input', bg: 'surface', min: NON_TEXT },
  { fg: 'primary', bg: 'surface', min: NON_TEXT },
];

function rootBlock(): string {
  const open = CSS.indexOf(':root {');
  expect(open).toBeGreaterThan(-1);
  return CSS.slice(open, CSS.indexOf('\n  }', open));
}

function readToken(name: string): [number, number, number] {
  const match = new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%;`).exec(
    rootBlock()
  );
  if (!match) throw new Error(`--${name} is missing or not an HSL channel triple`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function hslToRgb([h, s, l]: [number, number, number]): [number, number, number] {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg: string, bg: string): number {
  const a = luminance(hslToRgb(readToken(fg)));
  const b = luminance(hslToRgb(readToken(bg)));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('foundation token contrast', () => {
  it('meets every contrast pair', () => {
    const failures = PAIRS.map(pair => ({ ...pair, ratio: contrast(pair.fg, pair.bg) }))
      .filter(result => result.ratio < result.min)
      .map(result => `${result.fg} on ${result.bg}: ${result.ratio.toFixed(2)} < ${result.min}`);
    expect(failures).toEqual([]);
  });

  it('defines the secondary-text and fill tokens that were missing', () => {
    expect(() => readToken('muted-foreground')).not.toThrow();
    expect(() => readToken('muted')).not.toThrow();
  });

  it('keeps neutrals near-achromatic (saturation <= 8 %)', () => {
    for (const name of [
      'foreground',
      'background',
      'muted-foreground',
      'border',
      'border-strong',
    ]) {
      expect(readToken(name)[1]).toBeLessThanOrEqual(8);
    }
  });

  it('computes a known ratio, so a broken formula cannot pass silently', () => {
    expect(luminance(hslToRgb([0, 0, 100]))).toBeCloseTo(1, 5);
    expect(luminance(hslToRgb([0, 0, 0]))).toBeCloseTo(0, 5);
  });
});
