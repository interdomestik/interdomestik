import { afterEach, describe, expect, it, vi } from 'vitest';

import { authConfig } from './config';

describe('authConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('disables better-auth sign-in email custom throttling in favor of the app route limiter', () => {
    expect(authConfig.rateLimit?.customRules?.['/sign-in/email']).toBe(false);
  });

  it('keeps global better-auth rate limiting enabled outside automated environments', () => {
    expect(authConfig.rateLimit?.window).toBe(60);
    expect(authConfig.rateLimit?.max).toBe(100);
  });

  it('ignores CI and the automation flags for production releases', async () => {
    vi.stubEnv('INTERDOMESTIK_PRODUCTION', '1');
    vi.stubEnv('CI', 'true');
    vi.stubEnv('PLAYWRIGHT', '1');
    vi.stubEnv('INTERDOMESTIK_AUTOMATED', '1');
    vi.resetModules();

    const { authConfig: productionAuthConfig } = await import('./config');

    expect(productionAuthConfig.rateLimit.enabled).toBe(true);
  });

  it('does not fall back to localhost for production auth base URL', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('INTERDOMESTIK_DEPLOY_ENV', 'production');
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VERCEL_URL', '');
    vi.stubEnv('BETTER_AUTH_URL', '');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.resetModules();

    const { authConfig: productionAuthConfig } = await import('./config');

    expect(productionAuthConfig.baseURL).toBe('https://interdomestik.com');
  });

  it('falls back to the local door, never the production door, on a local production build', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VERCEL_URL', '');
    vi.stubEnv('BETTER_AUTH_URL', '');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.resetModules();

    const { authConfig: localAuthConfig } = await import('./config');

    expect(localAuthConfig.baseURL).toBe('http://interdomestik.localhost:3000');
  });

  it('gives a Vercel preview the exact staging hosts and no pattern', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_URL', 'interdomestik-3ig3hb7jl-ecohub.vercel.app');
    vi.stubEnv('BETTER_AUTH_URL', 'https://staging.interdomestik.com');
    vi.resetModules();

    const { authConfig: vercelAuthConfig } = await import('./config');

    expect(vercelAuthConfig.baseURL).toEqual({
      allowedHosts: ['staging.interdomestik.com'],
      fallback: 'https://staging.interdomestik.com',
      protocol: 'https',
    });
  });
});
