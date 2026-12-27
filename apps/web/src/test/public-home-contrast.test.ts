import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, type Hsl } from './contrast-ratio';

const tokens = readFileSync(
  path.resolve(__dirname, '../app/[locale]/components/home/public-home.module.css'),
  'utf8'
);

function color(name: string): Hsl {
  const match = new RegExp(`--home-${name}: ([\\d.]+) ([\\d.]+)% ([\\d.]+)%;`, 'u').exec(tokens);
  if (!match) throw new Error(`Missing HSL token --home-${name}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

describe('public home contrast', () => {
  it.each([
    ['text', 'ground', 7],
    ['text', 'surface', 7],
    ['text', 'incident', 7],
    ['incident-text', 'incident', 7],
    ['primary', 'surface', 4.5],
    ['primary', 'ground', 3],
    ['primary', 'incident', 3],
    ['surface', 'primary-hover', 4.5],
    ['step-text', 'step-ground', 4.5],
    ['control-edge', 'surface', 3],
    ['control-edge', 'incident', 3],
  ] as const)('keeps %s on %s at %s:1 or higher', (foreground, background, minimum) => {
    expect(contrastRatio(color(foreground), color(background))).toBeGreaterThanOrEqual(minimum);
  });
});
