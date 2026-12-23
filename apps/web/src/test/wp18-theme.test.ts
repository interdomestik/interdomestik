// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss, { type Rule } from 'postcss';
import tailwindcss from 'tailwindcss';
import { beforeAll, describe, expect, it } from 'vitest';
import { contrastRatio, type Hsl } from './contrast-ratio';

const UI = path.resolve(__dirname, '../../../../packages/ui');
const read = (file: string) => readFileSync(path.join(UI, 'src', file), 'utf8');
const IMPORT = "@import './styles/wp18-theme.css';\n";
const THEME = read('styles/wp18-theme.css');
const GLOBALS = read('globals.css');

async function build(css: string) {
  // The preset the app builds with, loaded by path: the test alias maps the package to its source.
  const { default: preset } = await import(path.join(UI, 'tailwind.config.js'));
  const result = await postcss([
    tailwindcss({ ...preset, content: [{ raw: 'h-10 text-sm rounded-lg bg-card' }] }),
  ]).process(css, { from: undefined });
  return result.root;
}
const scoped = (rule: Rule) =>
  rule.selectors.every(selector => selector.startsWith('[data-wp18-theme'));

describe('the scoped WP-18 theme', () => {
  let withTheme: postcss.Root;
  let without: postcss.Root;
  beforeAll(async () => {
    expect(GLOBALS).toContain(IMPORT);
    withTheme = await build(GLOBALS.replace(IMPORT, THEME));
    without = await build(GLOBALS.replace(IMPORT, ''));
  }, 30_000);

  it('leaves the generated CSS of every other screen as it was', () => {
    const rest = withTheme.clone();
    let removed = 0;
    rest.walkRules(rule => {
      if (!scoped(rule)) return;
      const { parent } = rule;
      rule.remove();
      removed += 1;
      if (parent?.type === 'atrule' && parent.nodes?.length === 0) parent.remove();
    });
    rest.walkComments(comment => void comment.remove());
    const expected = without.clone();
    expected.walkComments(comment => void comment.remove());
    const lines = (root: postcss.Root) =>
      root
        .toString()
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean);
    expect(removed).toBeGreaterThan(8);
    expect(lines(rest)).toEqual(lines(expected));
  });

  it('gives controls room to wrap and a target of at least 44 px', () => {
    const sizes: string[] = [];
    withTheme.walkRules(/^\[data-wp18-theme\] :is\(button/u, rule => {
      rule.walkDecls('min-height', declaration => void sizes.push(declaration.value));
      rule.walkDecls('white-space', declaration => expect(declaration.value).toBe('normal'));
    });
    expect(sizes).toHaveLength(2);
    for (const size of sizes) expect(Number.parseFloat(size) * 16).toBeGreaterThanOrEqual(44);
  });

  it('keeps whatever takes the focus clear of the sticky header and the bottom bar', () => {
    const margins = new Map<string, number>();
    withTheme.walkDecls('scroll-margin-block', declaration => {
      const { parent } = declaration;
      if (parent?.type !== 'rule' || !scoped(parent as Rule)) return;
      const { selector } = parent as Rule;
      const list = selector.indexOf(':is(');
      const listed = list >= 0 && selector.endsWith(')');
      const targets = listed ? selector.slice(list + ':is('.length, -1).split(', ') : [];
      for (const target of targets) {
        margins.set(target, Math.min(...declaration.value.split(' ').map(Number.parseFloat)) * 16);
      }
    });
    // The phone header with its row of tools is about 120 px high.
    for (const target of ['a', 'button', 'select', 'input', 'summary', '[tabindex]']) {
      expect(margins.get(target), target).toBeGreaterThanOrEqual(128);
    }
  });
});

const TEXT = 4.5;
const EDGE = 3;
const TEXT_ON = ['surface', 'background', 'warning-surface', 'success-surface'];
const PAIRS: readonly (readonly [string, string, number])[] = [
  ...TEXT_ON.flatMap(bg =>
    ['foreground', 'muted-foreground', 'primary', 'destructive'].map(fg => [fg, bg, TEXT] as const)
  ),
  ['primary-foreground', 'primary', TEXT],
  ['primary-foreground', 'primary-hover', TEXT],
  ['muted-foreground', 'muted', TEXT],
  ['foreground', 'muted', TEXT],
  ['info-soft-foreground', 'info-soft', TEXT],
  ['warning-soft-foreground', 'warning-soft', TEXT],
  ['success-soft-foreground', 'success-soft', TEXT],
  ...['surface', 'background', 'warning-surface', 'success-surface'].flatMap(bg => [
    ['input', bg, EDGE] as const,
    ['border-strong', bg, EDGE] as const,
    ['ring', bg, EDGE] as const,
  ]),
];

function tokens(css: string, selector: string): Map<string, Hsl> {
  const found = new Map<string, Hsl>();
  postcss.parse(css).walkRules(rule => {
    if (rule.selector !== selector) return;
    rule.each(node => {
      if (node.type !== 'decl') return;
      const triple = /^([\d.]+) ([\d.]+)% ([\d.]+)%$/u.exec(node.value);
      if (node.prop.startsWith('--') && triple) {
        found.set(node.prop.slice(2), [Number(triple[1]), Number(triple[2]), Number(triple[3])]);
      }
    });
  });
  return found;
}
const root = tokens(GLOBALS.replace(/@import[^;]*;|@tailwind[^;]*;/gu, ''), ':root');
const base = new Map([...root, ...tokens(THEME, '[data-wp18-theme]')]);
const staff = new Map([...base, ...tokens(THEME, "[data-wp18-theme='staff']")]);
const pick = (theme: Map<string, Hsl>, name: string): Hsl => {
  const value = theme.get(name);
  if (!value) throw new Error(`--${name} is not an HSL triple`);
  return value;
};

describe.each([
  ['review', base],
  ['staff', staff],
])('contrast of the %s theme', (_name, theme) => {
  it.each(PAIRS)('%s on %s is at least %d:1', (fg, bg, least) => {
    expect(contrastRatio(pick(theme, fg), pick(theme, bg))).toBeGreaterThanOrEqual(least);
  });

  it('keeps the title readable on the unchanged shell background', () => {
    const shell = pick(root, 'background');
    for (const fg of ['foreground', 'muted-foreground']) {
      expect(contrastRatio(pick(theme, fg), shell)).toBeGreaterThanOrEqual(TEXT);
    }
  });
});
