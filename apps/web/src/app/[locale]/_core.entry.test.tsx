import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isValidElement, Suspense, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const read = (file: string) => readFileSync(path.resolve(__dirname, file), 'utf8');
const ONEST = read('../fonts/onest.css');
const TOKENS = read('../../../../../packages/ui/src/styles/tokens.css');

const hoisted = vi.hoisted(() => ({
  getMessagesMock: vi.fn(async () => ({
    common: { loading: 'Loading' },
  })),
  loadAllMessagesMock: vi.fn(async () => ({ common: { loading: 'Loading' } })),
  nonceMock: vi.fn(() => false),
  connectionMock: vi.fn(async () => {}),
  setRequestLocaleMock: vi.fn(),
  headersMock: vi.fn(async () => new Headers()),
  notFoundMock: vi.fn(),
}));

vi.mock('@interdomestik/ui/globals.css', () => ({}));

vi.mock('next-intl/server', () => ({
  getMessages: hoisted.getMessagesMock,
  setRequestLocale: hoisted.setRequestLocaleMock,
}));

vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@/lib/security/csp-nonce', () => ({ isCspNonceActive: hoisted.nonceMock }));
vi.mock('next/server', () => ({ connection: hoisted.connectionMock }));

vi.mock('next/headers', () => ({
  headers: hoisted.headersMock,
}));

vi.mock('next/navigation', () => ({
  notFound: hoisted.notFoundMock,
}));

vi.mock('@/i18n/routing', () => ({
  routing: {
    locales: ['sq', 'en', 'sr', 'mk', 'de'],
  },
}));

vi.mock('@/i18n/messages', () => ({
  BASE_NAMESPACES: ['common'],
  loadAllMessages: hoisted.loadAllMessagesMock,
  pickMessages: (messages: Record<string, unknown>) => messages,
}));

vi.mock('@/components/accessibility/axe-provider', () => ({
  AxeProvider: () => null,
}));

vi.mock('@/components/analytics/analytics-scripts', () => ({
  AnalyticsScripts: () => null,
}));

vi.mock('@/components/pwa-registrar', () => ({
  PwaRegistrar: () => null,
}));

vi.mock('@/components/analytics/referral-tracker', () => ({
  ReferralTracker: () => null,
}));

vi.mock('@/components/privacy/cookie-consent-banner', () => ({
  CookieConsentBanner: () => null,
}));

vi.mock('@/components/providers/posthog-provider', () => ({
  PostHogProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@/components/providers/query-provider', () => ({
  QueryProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('sonner', () => ({
  Toaster: () => null,
}));

import RootLayout from './_core.entry';

function findElementByType(
  node: ReactNode,
  type: unknown
): ReactElement<{ children?: ReactNode }> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findElementByType(child, type);
      if (match) return match;
    }
    return undefined;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
  if (node.type === type) return node;
  return findElementByType(node.props.children, type);
}

describe('RootLayout font wiring', () => {
  beforeEach(() => {
    for (const mock of [
      hoisted.getMessagesMock,
      hoisted.loadAllMessagesMock,
      hoisted.headersMock,
      hoisted.connectionMock,
    ])
      mock.mockClear();
    hoisted.nonceMock.mockReturnValue(false);
  });

  it('uses bundled messages and keeps public children outside root suspense in nonce-off mode', async () => {
    const publicShell = <main data-testid="public-shell" />;
    const tree = await RootLayout({
      children: publicShell,
      params: Promise.resolve({ locale: 'en' }),
    });
    expect(hoisted.loadAllMessagesMock).toHaveBeenCalledWith('en', { strict: expect.any(Boolean) });
    expect(hoisted.getMessagesMock).not.toHaveBeenCalled();
    expect(hoisted.connectionMock).not.toHaveBeenCalled();
    expect(hoisted.headersMock).not.toHaveBeenCalled();
    expect(findElementByType(tree, Suspense)).toBeUndefined();
    expect(findElementByType(tree, 'main')).toBe(publicShell);
  });

  it('preserves request-dependent messages and nonce in report mode', async () => {
    hoisted.nonceMock.mockReturnValue(true);
    hoisted.headersMock.mockResolvedValueOnce(new Headers({ 'x-nonce': 'request-nonce' }));
    const tree = await RootLayout({ children: null, params: Promise.resolve({ locale: 'en' }) });
    expect(hoisted.getMessagesMock).toHaveBeenCalledOnce();
    expect(hoisted.loadAllMessagesMock).not.toHaveBeenCalled();
    expect(hoisted.connectionMock).toHaveBeenCalledOnce();
    const children = (tree.props.children.props.children as unknown[]).filter(
      isValidElement<{ nonce?: string; 'data-testid'?: string }>
    );
    expect(children.some(child => child.props.nonce === 'request-nonce')).toBe(true);
    expect(children.some(child => child.props['data-testid'] === 'page-ready')).toBe(true);
  });
  it('takes the one font of the standard from the stylesheets, from bundled files only', async () => {
    const tree = await RootLayout({
      children: null,
      params: Promise.resolve({ locale: 'en' }),
    });

    // A font variable on the body would win over the token on the root element.
    expect(tree.props.children.props.className).toBe('antialiased');
    expect(TOKENS).toContain('--font-sans: Onest,');
    const sources = [...ONEST.matchAll(/src: url\('([^']+)'\)/gu)].map(match => match[1]);
    expect(sources).toEqual([
      './onest-latin.woff2',
      './onest-latin-ext.woff2',
      './onest-cyrillic.woff2',
    ]);
    // Text and headings share these faces: both show fallback text while a subset loads.
    expect(TOKENS).toContain('--font-display: var(--font-sans);');
    const faces = ONEST.match(/@font-face\s*\{[^}]*\}/gu) ?? [];
    expect(faces).toHaveLength(sources.length);
    for (const face of faces) {
      expect(
        [...face.matchAll(/font-display:([^;]+);/gu)].map(match => match[1].trimStart())
      ).toEqual(['swap']);
      expect(face).toContain('font-weight: 100 900;');
    }
    expect(hoisted.headersMock).not.toHaveBeenCalled();
  });

  it('does not inject the devtools script by default', async () => {
    vi.stubEnv('NODE_ENV', 'development');

    try {
      const tree = await RootLayout({
        children: null,
        params: Promise.resolve({ locale: 'en' }),
      });

      const body = tree.props.children;
      const bodyChildren = Array.isArray(body.props.children)
        ? body.props.children
        : [body.props.children];

      expect(
        bodyChildren.some(
          (child: { type?: unknown } | null | undefined) => child?.type === 'script'
        )
      ).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('hides the Next devtools badge in development by default', async () => {
    vi.stubEnv('NODE_ENV', 'development');

    try {
      const tree = await RootLayout({
        children: null,
        params: Promise.resolve({ locale: 'en' }),
      });

      const body = tree.props.children;
      const bodyChildren = Array.isArray(body.props.children)
        ? body.props.children
        : [body.props.children];

      expect(
        bodyChildren.some(
          (child: { type?: unknown; props?: { children?: string } } | null | undefined) =>
            child?.type === 'style' &&
            typeof child?.props?.children === 'string' &&
            child.props.children.includes('Open Next.js Dev Tools')
        )
      ).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
