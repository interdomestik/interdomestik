import { buttonVariants } from '@interdomestik/ui';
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
  { fg: 'muted-foreground', bg: 'primary-soft', min: TEXT },
  { fg: 'muted-foreground', bg: 'muted', min: TEXT },
  { fg: 'sidebar-foreground', bg: 'sidebar-background', min: TEXT },
  { fg: 'accent-foreground', bg: 'accent', min: TEXT },
  { fg: 'warning-foreground', bg: 'warning', min: TEXT },
  { fg: 'info-foreground', bg: 'info', min: TEXT },
  { fg: 'success-soft-foreground', bg: 'success-soft', min: TEXT },
  { fg: 'warning-soft-foreground', bg: 'warning-soft', min: TEXT },
  { fg: 'destructive-soft-foreground', bg: 'destructive-soft', min: TEXT },
  { fg: 'info-soft-foreground', bg: 'info-soft', min: TEXT },
  { fg: 'border-strong', bg: 'surface', min: NON_TEXT },
  { fg: 'input', bg: 'surface', min: NON_TEXT },
  { fg: 'primary', bg: 'surface', min: NON_TEXT },
];

const FILLED_BUTTONS = [
  { variant: 'default', tone: 'primary' },
  { variant: 'destructive', tone: 'destructive' },
  { variant: 'success', tone: 'success' },
  { variant: 'secondary', tone: 'secondary' },
] as const;

function themeBlock(theme: string): string {
  const open = CSS.indexOf(`${theme} {`);
  expect(open).toBeGreaterThan(-1);
  return CSS.slice(open, CSS.indexOf('\n  }', open));
}

function readToken(name: string, theme = ':root'): [number, number, number] {
  const match = new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%;`).exec(
    themeBlock(theme)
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

function contrast(fg: string, bg: string, theme = ':root'): number {
  const a = luminance(hslToRgb(readToken(fg, theme)));
  const b = luminance(hslToRgb(readToken(bg, theme)));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('foundation token contrast', () => {
  it.each([
    ['intake labels', 'card-foreground', 'card'],
    ['mobile case links', 'foreground', 'surface'],
    ['staff reply timestamps and intake hints', 'muted-100', 'card'],
    ['member reply timestamps and read receipts', 'muted-100', 'primary-soft'],
    ['message input placeholder', 'muted-100', 'surface'],
  ])('keeps dark %s readable', (_label, fg, bg) => {
    expect(contrast(fg, bg, '.dark')).toBeGreaterThanOrEqual(TEXT);
  });

  it('meets every contrast pair', () => {
    const failures = PAIRS.map(pair => ({ ...pair, ratio: contrast(pair.fg, pair.bg) }))
      .filter(result => result.ratio < result.min)
      .map(result => `${result.fg} on ${result.bg}: ${result.ratio.toFixed(2)} < ${result.min}`);
    expect(failures).toEqual([]);
  });

  it.each(FILLED_BUTTONS)(
    'keeps the $variant label at 4.5:1 or higher at rest, hovered, and pressed',
    ({ variant, tone }) => {
      const classes = buttonVariants({ variant }).split(' ');
      const foreground = `${tone}-foreground`;
      expect(classes).toContain(`text-[hsl(var(--${foreground}))]`);

      for (const { prefix, fill } of [
        { prefix: '', fill: tone },
        { prefix: 'hover:', fill: `${tone}-hover` },
        { prefix: 'active:', fill: `${tone}-hover` },
      ]) {
        expect(classes).toContain(`${prefix}bg-[hsl(var(--${fill}))]`);
        expect(contrast(foreground, fill), `${prefix || 'rest:'} ${fill}`).toBeGreaterThanOrEqual(
          TEXT
        );
      }
    }
  );

  it('keeps pressed controls opaque', () => {
    const declarations = /\.interactive-press:active\s*\{([^}]*)\}/u.exec(CSS)?.[1];
    expect(declarations).toBeDefined();
    expect(declarations).not.toMatch(/\bopacity\s*:/u);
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
