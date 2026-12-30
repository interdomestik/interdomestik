import 'next/dist/server/node-environment-baseline';
import { actionAsyncStorage } from 'next/dist/server/app-render/action-async-storage.external';
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external';
import { createRequestStore } from 'next/dist/server/async-storage/request-store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { subscriptionClosedFailure } from '@/actions/subscription/paddle-closed';
import mkMembership from '@/messages/mk/membership.json';
import sqMembership from '@/messages/sq/membership.json';

const hoisted = vi.hoisted(() => ({
  routeLocale: vi.fn(),
  headers: vi.fn(),
  translations: vi.fn(),
}));

vi.mock('next-intl/server', () => ({
  getRequestConfig: (config: unknown) => config,
  getTranslations: hoisted.translations,
}));
vi.mock('next/headers', () => ({ headers: hoisted.headers }));
vi.mock('next/root-params', () => ({ locale: hoisted.routeLocale }));
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }));
vi.mock('./routing', () => ({
  routing: { locales: ['sq', 'en', 'sr', 'mk'], defaultLocale: 'sq' },
}));
vi.mock('./messages', () => ({
  loadAllMessages: (locale: string) => Promise.resolve({ of: locale }),
}));

import requestConfig from './request';

type Params = { locale?: string; requestLocale: Promise<string | undefined> };
const resolve = async (params: Partial<Params> = {}) => {
  const config = requestConfig as unknown as (p: Params) => Promise<{
    locale: string;
    messages: { of: string };
  }>;
  const { locale, messages } = await config({
    requestLocale: Promise.resolve(undefined),
    ...params,
  });
  expect(messages.of).toBe(locale);
  return locale;
};

describe('request locale', () => {
  beforeEach(() => {
    hoisted.routeLocale.mockReset().mockResolvedValue('mk');
    hoisted.headers.mockReset().mockResolvedValue(new Headers());
  });

  it("takes the route's locale before setRequestLocale has recorded one", async () => {
    await expect(resolve()).resolves.toBe('mk');
  });

  it('lets a caller name another locale', async () => {
    await expect(resolve({ locale: 'en' })).resolves.toBe('en');
  });

  it('uses the recorded locale where there are no root parameters', async () => {
    hoisted.routeLocale.mockRejectedValue(new Error('used inside a Server Action'));
    await expect(resolve({ requestLocale: Promise.resolve('sr') })).resolves.toBe('sr');
  });

  it('requires an explicit locale to override the default in an action without locale metadata', async () => {
    hoisted.routeLocale.mockRejectedValue(new Error('used inside a Server Action'));
    await expect(resolve()).resolves.toBe('sq');
    await expect(resolve({ locale: 'mk' })).resolves.toBe('mk');
  });

  it('falls back to the default for an unknown or absent locale', async () => {
    hoisted.routeLocale.mockResolvedValue('xx');
    await expect(resolve()).resolves.toBe('sq');
    hoisted.routeLocale.mockResolvedValue(undefined);
    await expect(resolve()).resolves.toBe('sq');
  });
});

describe('action page locale', () => {
  const origin = 'https://pilot.example.test';

  function setHeaders(referer: string | null, overrides: Record<string, string> = {}) {
    const headers = new Headers({
      host: 'pilot.example.test',
      origin,
      'x-forwarded-proto': 'https',
      'next-url': '/sq/other-page',
      ...overrides,
    });
    if (referer !== null) headers.set('referer', referer);
    hoisted.headers.mockResolvedValue(headers);
  }

  function runAction<T>(callback: () => T, phase: 'action' | 'render' = 'action') {
    const request = createRequestStore({
      phase,
      headers: new Headers(),
      onUpdateCookies: undefined,
      url: { pathname: '/' },
      rootParams: {},
      implicitTags: { tags: [], expirationsByCacheKind: new Map() },
      resumeDataCache: null,
      previewProps: undefined,
      isHmrRefresh: false,
      serverComponentsHmrCache: undefined,
      hmrRefreshHash: undefined,
      stagedFallbackParams: null,
    });
    return actionAsyncStorage.run({ isAction: true }, () =>
      workUnitAsyncStorage.run(request, callback)
    );
  }

  const action = (params?: Partial<Params>) => runAction(() => resolve(params));

  beforeEach(() => {
    hoisted.routeLocale.mockReset().mockRejectedValue(new Error('used inside a Server Action'));
    hoisted.headers.mockReset();
  });

  it.each([
    ['Macedonian', `${origin}/mk/member?tab=cases`, 'mk'],
    ['Albanian', `${origin}/sq/member`, 'sq'],
    ['unknown segment', `${origin}/xx/mk`, 'sq'],
    ['missing header', null, 'sq'],
    ['foreign host', 'https://other.example.test/mk', 'sq'],
    ['different scheme', 'http://pilot.example.test/mk', 'sq'],
    ['different port', 'https://pilot.example.test:3000/mk', 'sq'],
    ['extra text', `${origin}/mk/member extra`, 'sq'],
    ['duplicate header', `${origin}/mk, ${origin}/sq`, 'sq'],
    ['credentials', 'https://extra@pilot.example.test/mk', 'sq'],
    ['fragment', `${origin}/mk#extra`, 'sq'],
    ['encoded segment', `${origin}/%6dk`, 'sq'],
    ['empty first segment', `${origin}//mk`, 'sq'],
  ])('resolves %s', async (_label, referer, expected) => {
    setHeaders(referer);
    await expect(action()).resolves.toBe(expected);
  });

  it.each([
    ['mk', mkMembership.membership.CLOSED],
    ['sq', sqMembership.membership.CLOSED],
  ])('returns the subscription refusal shown on /%s', async (segment, error) => {
    setHeaders(`${origin}/${segment}/member/membership`);
    const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl');
    hoisted.translations.mockImplementationOnce(async (namespace: 'membership') => {
      const locale = await resolve();
      return createTranslator({
        locale,
        messages: locale === 'mk' ? mkMembership : sqMembership,
        namespace,
      });
    });
    await expect(runAction(subscriptionClosedFailure)).resolves.toEqual({
      success: false,
      code: 'CLOSED',
      error,
    });
  });

  it('requires the origin and request host to agree with the referrer', async () => {
    setHeaders(`${origin}/mk`, { origin: 'https://other.example.test' });
    await expect(action()).resolves.toBe('sq');
    setHeaders(`${origin}/mk`, { host: 'other.example.test' });
    await expect(action()).resolves.toBe('sq');
  });

  it('prefers caller, route and recorded locales to the page hint', async () => {
    setHeaders(`${origin}/mk`);
    await expect(action({ locale: 'en' })).resolves.toBe('en');
    await expect(action({ requestLocale: Promise.resolve('sr') })).resolves.toBe('sr');
    hoisted.routeLocale.mockResolvedValue('sq');
    await expect(action({ requestLocale: Promise.resolve('sr') })).resolves.toBe('sq');
    expect(hoisted.headers).not.toHaveBeenCalled();
  });

  it('ignores a referrer in route handlers and outside actions', async () => {
    setHeaders(`${origin}/mk`, { 'next-action': 'action-header' });
    await expect(
      runAction(() => actionAsyncStorage.run({ isAppRoute: true, isAction: true }, () => resolve()))
    ).resolves.toBe('sq');
    await expect(runAction(() => resolve(), 'render')).resolves.toBe('sq');
    await expect(resolve()).resolves.toBe('sq');
    expect(hoisted.headers).not.toHaveBeenCalled();
  });
});
