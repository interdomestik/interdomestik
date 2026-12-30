// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import postcss, { type Rule } from 'postcss';
import tailwindcss from 'tailwindcss';
import { beforeAll, describe, expect, it } from 'vitest';
import { contrastRatio, type Hsl } from './contrast-ratio';

const UI = path.resolve(__dirname, '../../../../packages/ui');
const read = (file: string) => readFileSync(path.join(UI, 'src', file), 'utf8');
const TOKENS = read('styles/tokens.css');
const GLOBALS = read('globals.css');
const IMPORT = "@import './styles/wp18.css';\n";
const FILES = [...read('styles/wp18.css').matchAll(/@import '\.\/(wp18-[a-z]+\.css)';/gu)].map(
  match => `styles/${match[1]}`
);
const DESIGN = FILES.map(read).join('\n');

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
    expect([...FILES].sort((a, b) => a.localeCompare(b))).toEqual(
      readdirSync(path.join(UI, 'src/styles'))
        .filter(file => file.startsWith('wp18-'))
        .map(file => `styles/${file}`)
        .sort((a, b) => a.localeCompare(b))
    );
    expect(GLOBALS).toContain(IMPORT);
    withTheme = await build(GLOBALS.replaceAll(IMPORT, () => DESIGN));
    without = await build(GLOBALS.replaceAll(IMPORT, ''));
  }, 30_000);

  it('defines the colours, corners and fonts once, for every page', () => {
    // Outside the token file only the membership card names its two greens.
    const local = new Set<string>();
    postcss.parse(DESIGN).walkDecls(/^--/u, ({ prop }) => void local.add(prop));
    expect([...local].sort((a, b) => a.localeCompare(b))).toEqual([
      '--card-green',
      '--card-green-deep',
    ]);
    const lines = GLOBALS.split(/[\n\r\u2028\u2029]/u);
    expect(lines.filter(line => /^--[a-z]/u.test(line.trimStart()))).toEqual([]);
    const names = tokens(TOKENS, ':root');
    for (const name of ['primary', 'background', 'foreground', 'success-surface', 'brand-deep']) {
      expect(names.has(name), name).toBe(true);
    }
  });

  it('changes the form of parts only inside the scope', () => {
    const rest = withTheme.clone();
    let removed = 0;
    rest.walkRules(rule => {
      if (!scoped(rule)) return;
      rule.remove();
      removed += 1;
    });
    rest.walkComments(comment => void comment.remove());
    rest.walkAtRules(/^(?:media|container)$/u, group => {
      if (group.nodes?.length === 0) group.remove();
    });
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
    let base = 0;
    withTheme.walkRules(/^\[data-wp18-theme\]\s+:is\(\s*button:not/u, rule => {
      rule.walkDecls('min-height', () => void (base += 1));
      rule.walkDecls('white-space', declaration => expect(declaration.value).toBe('normal'));
    });
    expect(base).toBe(1);
    // No later rule makes one smaller. Only marks that nobody can press may be lower.
    const low = new Set<string>();
    withTheme.walkDecls(/^(?:min-height|min-block-size)$/u, ({ parent, value }) => {
      if (parent?.type !== 'rule' || !scoped(parent as Rule)) return;
      const rem = /^([\d.]+)rem$/u.exec(value);
      if (!rem || Number(rem[1]) * 16 < 44) low.add((parent as Rule).selector);
    });
    expect([...low].sort((a, b) => a.localeCompare(b))).toEqual([
      "[data-wp18-theme] [data-slot='badge']",
      "[data-wp18-theme] [data-slot='membership-card-head']",
      "[data-wp18-theme] [data-slot='status']",
    ]);
  });

  it('keeps whatever takes the focus clear of the sticky header and the bottom bar', () => {
    const margins = new Map<string, number>();
    withTheme.walkDecls('scroll-margin-block', declaration => {
      const { parent } = declaration;
      if (parent?.type !== 'rule' || !scoped(parent as Rule)) return;
      const { selector } = parent as Rule;
      if (selector.startsWith("[data-wp18-theme='public']")) return;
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

  it('has one colour for every audience, three corners and one font', () => {
    const named = new Set(
      [...DESIGN.matchAll(/\[data-wp18-theme='([a-z-]+)'\]/gu)].map(match => match[1])
    );
    expect([...named]).toEqual(['public']);
    const values = new Map<string, string[]>();
    postcss.parse(TOKENS).walkDecls(/^--(?:radius|font|primary$)/u, declaration => {
      if ((declaration.parent as Rule).selector !== ':root') return;
      values.set(declaration.prop, [...(values.get(declaration.prop) ?? []), declaration.value]);
    });
    expect(Object.fromEntries(values)).toEqual({
      '--primary': ['212.9 94% 39.2%'],
      '--radius': ['0.875rem'],
      '--radius-panel': ['1.25rem'],
      '--radius-sheet': ['1.75rem'],
      '--font-sans': ['Onest, system-ui, -apple-system, sans-serif'],
      '--font-display': ['var(--font-sans)'],
    });
  });

  it('writes no text below 14 px and no free colour outside the card and closing action', () => {
    // Every size is written in rem, alone or as the lower end of clamp(); any other form is
    // refused. A limit in vw is measured on the narrowest phone, 320 px.
    const CLAMP = String.raw`clamp\(([\d.]+)rem, [\d.]+rem \+ [\d.]+vw, [\d.]+rem\)`;
    const SIZE = new RegExp(
      String.raw`^(?:([\d.]+)rem|${CLAMP}|min\((?:([\d.]+)rem|${CLAMP}), ([\d.]+)vw\))$`,
      'u'
    );
    const small: string[] = [];
    let sizes = 0;
    postcss.parse(DESIGN).walkDecls(/^font(?:-size)?$/u, declaration => {
      sizes += 1;
      const size = SIZE.exec(declaration.value);
      const least = Number(size?.slice(1, 5).find(Boolean) ?? 0) * 16;
      const limit = size?.[5] ? (Number(size[5]) / 100) * 320 : least;
      if (Math.min(least, limit) < 14) small.push(declaration.toString());
    });
    expect(sizes).toBeGreaterThan(20);
    expect(small).toEqual([]);
    expect(DESIGN).not.toMatch(/#[\da-f]{3,8}\b/iu);
  });

  it('keeps focus clear of the sticky header and the bottom bar in the design theme', () => {
    const margins = new Map<string, number>();
    withTheme.walkDecls('scroll-margin-block', declaration => {
      const { parent } = declaration;
      if (parent?.type !== 'rule' || !scoped(parent as Rule)) return;
      const { selector } = parent as Rule;
      // Public pages have their own header and their own rule.
      if (selector.startsWith("[data-wp18-theme='public']")) return;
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
const WHITE: Hsl = [0, 0, 100];
const PAIRS: readonly (readonly [string, string, number])[] = [
  ...TEXT_ON.flatMap(bg =>
    ['foreground', 'muted-foreground', 'primary', 'destructive'].map(fg => [fg, bg, TEXT] as const)
  ),
  ['primary-foreground', 'primary', TEXT],
  ['primary-foreground', 'primary-hover', TEXT],
  ['muted-foreground', 'muted', TEXT],
  ['foreground', 'muted', TEXT],
  // The quiet button, the current place, "your turn" and the hover grounds.
  ...['primary-soft', 'primary-mark'].flatMap(bg => [
    ['foreground', bg, TEXT] as const,
    ['muted-foreground', bg, TEXT] as const,
    ['primary', bg, TEXT] as const,
    ['primary-hover', bg, TEXT] as const,
  ]),
  ['secondary-foreground', 'secondary', TEXT],
  ['secondary-foreground', 'secondary-hover', TEXT],
  ['accent-foreground', 'accent', TEXT],
  ['popover-foreground', 'popover', TEXT],
  ['foreground', 'brand-mint', TEXT],
  ['brand-mint', 'brand-deep', EDGE],
  ['success', 'primary-soft', EDGE],
  ['destructive-soft-foreground', 'destructive-soft', TEXT],
  ['ring', 'primary-soft', EDGE],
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
const root = tokens(TOKENS, ':root');
const pick = (theme: Map<string, Hsl>, name: string): Hsl => {
  const value = theme.get(name);
  if (!value) throw new Error(`--${name} is not an HSL triple`);
  return value;
};

describe('contrast of the scoped theme', () => {
  const theme = root;
  it.each(PAIRS)('%s on %s is at least %d:1', (fg, bg, least) => {
    expect(contrastRatio(pick(theme, fg), pick(theme, bg))).toBeGreaterThanOrEqual(least);
  });

  it('keeps white text readable on the dark panel and on the green card', () => {
    const card = tokens(
      DESIGN,
      "[data-wp18-theme] [data-slot='membership-card'][data-tone='valid']"
    );
    for (const ground of [
      pick(theme, 'brand-deep'),
      pick(card, 'card-green'),
      pick(card, 'card-green-deep'),
    ]) {
      expect(contrastRatio(WHITE, ground)).toBeGreaterThanOrEqual(TEXT);
    }
  });
});

describe('contrast of the office 1.1 parts', () => {
  const theme = new Map([...root, ...tokens(TOKENS, '[data-wp18-theme][data-office-standard]')]);
  it.each([
    ['muted-foreground', 'surface', TEXT],
    ['muted-foreground', 'surface-subtle', TEXT],
    ['muted-foreground', 'row-closed', TEXT],
    ['foreground', 'primary-soft', TEXT],
    ['primary', 'primary-soft', TEXT],
    ['primary-hover', 'primary-mark', TEXT],
    ['warning-soft-foreground', 'warning-soft', TEXT],
    ['destructive-ink', 'destructive-surface', TEXT],
    ['border-strong', 'surface', EDGE],
    ['primary', 'surface', EDGE],
    ['warning-border', 'background', EDGE],
    ['primary', 'background', EDGE],
  ] as const)('%s on %s is at least %d:1', (fg, bg, least) => {
    expect(contrastRatio(pick(theme, fg), pick(theme, bg))).toBeGreaterThanOrEqual(least);
  });
});
