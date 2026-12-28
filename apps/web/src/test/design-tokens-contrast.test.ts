import { buttonVariants, cn } from '@interdomestik/ui';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, hslToRgb, luminance, type Hsl } from './contrast-ratio';

// Read the shared stylesheets so changes to token values affect the contrast assertions.
const read = (file: string) =>
  readFileSync(path.resolve(__dirname, '../../../../packages/ui/src', file), 'utf8');
const CSS = read('globals.css');
const TOKENS = read('styles/tokens.css');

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
  { fg: 'sidebar-foreground', bg: 'sidebar-accent', min: TEXT },
  // The line button and the second series of the charts.
  { fg: 'primary', bg: 'surface', min: TEXT },
  { fg: 'primary', bg: 'primary-soft', min: TEXT },
  { fg: 'muted-500', bg: 'card', min: NON_TEXT },
  { fg: 'accent-foreground', bg: 'accent', min: TEXT },
  { fg: 'warning-foreground', bg: 'warning', min: TEXT },
  { fg: 'info-foreground', bg: 'info', min: TEXT },
  { fg: 'success-soft-foreground', bg: 'success-soft', min: TEXT },
  { fg: 'warning-soft-foreground', bg: 'warning-soft', min: TEXT },
  { fg: 'destructive-soft-foreground', bg: 'destructive-soft', min: TEXT },
  { fg: 'info-soft-foreground', bg: 'info-soft', min: TEXT },
  { fg: 'border-strong', bg: 'surface', min: NON_TEXT },
  { fg: 'input', bg: 'surface', min: NON_TEXT },
];

const FILLED_BUTTONS = [
  { variant: 'default', tone: 'primary' },
  { variant: 'destructive', tone: 'destructive' },
  { variant: 'success', tone: 'success' },
  { variant: 'secondary', tone: 'secondary' },
] as const;

function themeBlock(theme: string): string {
  const open = TOKENS.indexOf(`${theme} {`);
  expect(open).toBeGreaterThan(-1);
  return TOKENS.slice(open, TOKENS.indexOf('\n}', open));
}

function readToken(name: string, theme = ':root'): [number, number, number] {
  const block = themeBlock(theme);
  const at = block.indexOf(`--${name}:`);
  const value = at < 0 ? '' : block.slice(at + name.length + 3, block.indexOf(';', at)).trim();
  const match = /^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/u.exec(value);
  if (!match) throw new Error(`--${name} is missing or not an HSL channel triple`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function contrast(fg: string, bg: string, theme = ':root'): number {
  return contrastRatio(readToken(fg, theme), readToken(bg, theme));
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

  it('keeps every step of the text scale readable where older screens use it as text', () => {
    for (const step of ['muted-500', 'muted-700', 'muted-900']) {
      for (const ground of ['background', 'surface', 'muted', 'primary-soft']) {
        expect(contrast(step, ground), `${step} on ${ground}`).toBeGreaterThanOrEqual(TEXT);
      }
    }
  });

  it('computes a known ratio, so a broken formula cannot pass silently', () => {
    expect(luminance(hslToRgb([0, 0, 100]))).toBeCloseTo(1, 5);
    expect(luminance(hslToRgb([0, 0, 0]))).toBeCloseTo(0, 5);
  });
});

// A class on a control or a title can undo what the tokens guarantee.
describe('classes that override the tokens', () => {
  const SRC = path.resolve(__dirname, '..');
  const source = (file: string) => readFileSync(path.join(SRC, file), 'utf8');
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
    file => file.endsWith('.tsx') && !file.endsWith('.test.tsx')
  );

  it('gives a white label on a line or ghost button its own ground', () => {
    // The two variants bring a ground of their own: white at rest, or soft blue on hover.
    const GROUND = { outline: /(?<![\w:-])bg-/u, ghost: /(?<![\w-])hover:bg-/u } as const;
    let checked = 0;
    const lost = files.filter(file =>
      source(file)
        .split('<Button')
        .slice(1)
        .some(part => {
          const tag = part.split('<', 1)[0];
          const variant = /variant="(outline|ghost)"/u.exec(tag)?.[1] as keyof typeof GROUND;
          if (!variant || !/(?<![\w:-])text-white(?![\w/-])/u.test(tag)) return false;
          checked += 1;
          return !GROUND[variant].test(tag);
        })
    );
    expect(checked).toBeGreaterThan(0);
    expect(lost).toEqual([]);
  });

  it('never fades a clipped title into the soft secondary ground', () => {
    const faded = files.filter(file =>
      source(file)
        .split('\n')
        .some(line => /text-transparent.*\b(?:from|via|to)-secondary(?![\w-])/u.test(line))
    );
    expect(faded).toEqual([]);
  });

  it('draws the unselected claim-draft category edge at 3:1', () => {
    const category = source('components/claims/claim-draft-intake/main-panel.tsx')
      .split('<button')
      .find(button => button.includes('data-testid={`claim-draft-category-${category.id}`}'));
    const classes = /className=\{`([^`]+)`\}/u.exec(category ?? '')?.[1];
    expect(classes?.split(/\s+/u)).toContain('border');
    expect(classes).toContain(
      ": 'border-[hsl(var(--border-strong))] bg-[hsl(var(--surface))] dark:border-[hsl(var(--muted-400))]'"
    );
    for (const ground of ['surface', 'background']) {
      expect(contrast('border-strong', ground)).toBeGreaterThanOrEqual(NON_TEXT);
      expect(contrast('muted-400', ground, '.dark')).toBeGreaterThanOrEqual(NON_TEXT);
    }
  });

  it('draws the Help Now control edge with the 3:1 token', () => {
    expect(source('features/help-now/help-now-experience.tsx')).toContain(
      'rounded-lg border border-input bg-white'
    );
  });
});

// The closing band of the services page: white text over a gradient, on the white page.
describe('services closing band', () => {
  const services = path.resolve(__dirname, '../app/[locale]/(site)/services');
  const part = (file: string, marker: string) =>
    readFileSync(path.join(services, file), 'utf8').split(marker)[1];
  const band = part('_sections.tsx', '{/* Final CTA */}');
  // The WhatsApp button of the band waits for the office of the host, so it has its own file.
  const action = part('_office-actions.tsx', 'function OfficeWhatsapp');
  const WHITE: Hsl = [0, 0, 100];
  type Rgb = [number, number, number];

  const over = (top: Rgb, alpha: number, ground: Rgb) =>
    top.map((channel, i) => channel * alpha + ground[i] * (1 - alpha)) as Rgb;
  const ratio = (one: Rgb, other: Rgb) => {
    const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b);
    return (high + 0.05) / (low + 0.05);
  };
  const white = (alpha: number, ground: Rgb) => over(hslToRgb(WHITE), alpha, ground);
  const alphaOf = (classes: string, pattern: RegExp) => {
    const match = pattern.exec(classes);
    expect(match, `${pattern} in ${classes}`).not.toBeNull();
    return Number(match?.[1] ?? 100) / 100;
  };

  // Both ends; a straight gradient has no lighter point between them.
  const grounds = ['from', 'to'].map(stop => {
    const match = new RegExp(
      `(?<![\\w-])${stop}-(?:\\[hsl\\(var\\(--([\\w-]+)\\)\\)\\]|([a-z-]+))(?:/(\\d+))?(?=[\\s"])`
    ).exec(band);
    const fill = hslToRgb(readToken(match?.[1] ?? match?.[2] ?? 'missing'));
    return over(fill, Number(match?.[3] ?? 100) / 100, hslToRgb(WHITE));
  });
  const lowest = (measure: (ground: Rgb) => number) => Math.min(...grounds.map(measure));
  const button = cn(
    buttonVariants({
      variant: 'outline',
      size: 'xl',
      className: /variant="outline"\s+className="([^"]+)"/u.exec(action)?.[1],
    })
  );

  it('keeps the subtitle at 4.5:1', () => {
    const alpha = alphaOf(band, /<p className="[^"]*\btext-white\/(\d+)/u);
    expect(lowest(ground => ratio(white(alpha, ground), ground))).toBeGreaterThanOrEqual(TEXT);
  });

  it('keeps the WhatsApp label at 4.5:1 at rest, focused, hovered and pressed', () => {
    expect(band).toContain('{whatsappAction}');
    expect(button.split(' ')).toEqual(expect.arrayContaining(['text-white', 'bg-transparent']));
    // Focus and press add no fill; hover does, and stays while the pointer presses.
    expect(button).not.toMatch(/(?:focus|focus-visible|active):(?:bg|text)-/u);
    const hover = alphaOf(button, /(?<![\w-])hover:bg-white\/(\d+)/u);
    for (const alpha of [0, hover]) {
      expect(
        lowest(ground => ratio(white(1, ground), white(alpha, ground)))
      ).toBeGreaterThanOrEqual(TEXT);
    }
  });

  it('draws the WhatsApp edge at 3:1 against the band and the hover fill', () => {
    const edge = alphaOf(button, /(?<![\w:-])border-white\/(\d+)/u);
    const hover = alphaOf(button, /(?<![\w-])hover:bg-white\/(\d+)/u);
    // At rest against the band; hovered, the edge lies on the fill and is seen against both sides.
    expect(lowest(ground => ratio(white(edge, ground), ground))).toBeGreaterThanOrEqual(NON_TEXT);
    expect(
      lowest(ground => ratio(white(edge, white(hover, ground)), white(hover, ground)))
    ).toBeGreaterThanOrEqual(NON_TEXT);
  });
});

describe('control radius', () => {
  it('maps rounded-lg to the 14 px token', () => {
    expect(themeBlock(':root')).toContain('--radius: 0.875rem;');
    expect(read('../tailwind.config.js')).toContain("lg: 'var(--radius)'");
  });

  it.each([
    ['claim-draft-intake/main-panel.tsx', 'data-testid={`claim-draft-category-'],
    ['claim-draft-intake/draft-continuation-notice.tsx', '<button'],
    ['claim-draft-intake/index.tsx', '<label'],
  ])('gives the control in %s the token', (file, marker) => {
    const code = readFileSync(path.resolve(__dirname, '../components/claims', file), 'utf8');
    const classes = /className=(?:"|\{`)([^"`]*?)(?:"|\$\{)/u.exec(
      code.slice(code.indexOf(marker))
    )?.[1];
    expect(classes?.split(' ').filter(name => name.startsWith('rounded'))).toEqual([
      'rounded-[var(--radius)]',
    ]);
  });
});
