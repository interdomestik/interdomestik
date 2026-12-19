/**
 * Test Setup File
 *
 * This file is automatically loaded before each test file.
 * It sets up global mocks, testing utilities, and test environment.
 */

import '@testing-library/jest-dom';
import { afterEach, beforeAll, beforeEach, vi } from 'vitest';

import { installConsoleErrorFilter } from './console-error-filter';

// Set critical env vars at module load time.
// Some app modules (e.g. Supabase client) are initialized during import, which happens
// before `beforeAll()` hooks run.
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://localhost:54321';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key';

// One entry door (owner, 2026-12-19). The explicit unit default is "no door configured": on a local
// release that admits the door hostname on any port (lib/tenant/door-host.ts isDoorAuthority), so
// the door branches stay active. A door from the runner's environment (an operator's
// NEUTRAL_DOOR_HOST, the retired IDA_HOST) and a door left behind by an earlier test must not leak:
// the default applies at file load, for modules that read it on import, and again before every
// test. A test that needs a configured door pins it with vi.stubEnv in the test or its beforeEach
// (getOpsClaimDetail.test.ts runs every case in both modes; both page tests pin doors per case).
const UNIT_DOOR_ENV = ['NEUTRAL_DOOR_HOST', 'IDA_HOST'] as const;
function applyUnitDoorDefault(): void {
  for (const name of UNIT_DOOR_ENV) delete process.env[name];
}
applyUnitDoorDefault();
beforeEach(applyUnitDoorDefault);

// ═══════════════════════════════════════════════════════════════════════════════
// GLOBAL MOCKS
// ═══════════════════════════════════════════════════════════════════════════════

// Mock Next.js navigation
vi.mock('next/navigation', async () => ({
  // The action wrappers rethrow Next control flow through the real helper.
  unstable_rethrow: (await vi.importActual<typeof import('next/navigation')>('next/navigation'))
    .unstable_rethrow,
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/en/member',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ locale: 'en' }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

// Mock next/headers
vi.mock('next/headers', () => ({
  headers: () => new Headers(),
  cookies: () => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  }),
}));

// Mock next/cache
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: vi.fn(fn => fn),
}));

// Mock next-intl
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
  useMessages: () => ({}),
  getTranslations: vi.fn(() => (key: string) => key),
  getLocale: vi.fn(() => 'en'),
}));

// Mock ResizeObserver (needed for many UI components)
class ResizeObserverMock implements ResizeObserver {
  constructor(readonly callback: ResizeObserverCallback) {}

  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

// Mock IntersectionObserver
class IntersectionObserverMock {
  readonly root = null;
  readonly rootMargin = '';
  readonly thresholds = [];
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  takeRecords = vi.fn(() => []);
}

// ═══════════════════════════════════════════════════════════════════════════════
// GLOBAL SETUP
// ═══════════════════════════════════════════════════════════════════════════════

beforeAll(() => {
  // Setup browser APIs
  globalThis.ResizeObserver = ResizeObserverMock;
  globalThis.IntersectionObserver =
    IntersectionObserverMock as unknown as typeof IntersectionObserver;

  // Mock window.matchMedia
  const matchesWidthQuery = (query: string): boolean => {
    // Only a standalone width query is answered; anything compound stays false as before.
    const match = /^\s*\((min|max)-width:\s*([\d.]+)px\)\s*$/.exec(query);
    if (!match) return false;
    const width = globalThis.innerWidth ?? 1024;
    return match[1] === 'min' ? width >= Number(match[2]) : width <= Number(match[2]);
  };
  Object.defineProperty(globalThis, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      // Width queries answer from window.innerWidth (jsdom: 1024 = desktop), so hooks that read
      // `(min-width: 768px)` behave like the old innerWidth checks; every other query stays false.
      matches: matchesWidthQuery(query),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });

  // Mock window.localStorage
  const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
      getItem: vi.fn((key: string) => store[key] || null),
      setItem: vi.fn((key: string, value: string) => {
        store[key] = value.toString();
      }),
      removeItem: vi.fn((key: string) => {
        delete store[key];
      }),
      clear: vi.fn(() => {
        store = {};
      }),
      key: vi.fn((index: number) => Object.keys(store)[index] || null),
      get length() {
        return Object.keys(store).length;
      },
    };
  })();
  vi.stubGlobal('localStorage', localStorageMock);

  // Mock fetch
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({}),
      })
    )
  );

  // Mock scrollTo
  vi.stubGlobal('scrollTo', vi.fn());

  installConsoleErrorFilter();
});

afterEach(() => {
  vi.clearAllMocks();
});

// ═══════════════════════════════════════════════════════════════════════════════
// CUSTOM MATCHERS & UTILITIES
// ═══════════════════════════════════════════════════════════════════════════════

// Extend expect with custom matchers if needed
// expect.extend({
//   toBeValidClaim(received) {
//     // Custom matcher implementation
//   },
// });
