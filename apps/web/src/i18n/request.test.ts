import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ routeLocale: vi.fn() }));

vi.mock('next-intl/server', () => ({ getRequestConfig: (config: unknown) => config }));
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
