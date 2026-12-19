import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailLinkOriginError, resolveTenantEmailOrigins } from './email-link-origins';

const CLEARED_KEYS = [
  'VERCEL',
  'VERCEL_URL',
  'VERCEL_ENV',
  'VERCEL_TARGET_ENV',
  'INTERDOMESTIK_DEPLOY_ENV',
  'BETTER_AUTH_URL',
  'NEXT_PUBLIC_APP_URL',
  'KS_HOST',
  'MK_HOST',
  'AL_HOST',
  'PILOT_HOST',
];

function stub(env: Record<string, string>): void {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

function refusal(): string | undefined {
  try {
    resolveTenantEmailOrigins('tenant_ks');
  } catch (error) {
    expect(error).toBeInstanceOf(EmailLinkOriginError);
    return (error as EmailLinkOriginError).reason;
  }
  return undefined;
}

const STAGING = 'https://staging.example.test';

describe('resolveTenantEmailOrigins', () => {
  beforeEach(() => {
    for (const key of CLEARED_KEYS) vi.stubEnv(key, '');
    vi.stubEnv('NODE_ENV', 'production');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns a hosted production member to the one door, whatever the configured URL', () => {
    stub({
      VERCEL: '1',
      VERCEL_ENV: 'production',
      BETTER_AUTH_URL: 'https://www.interdomestik.com',
    });
    expect(resolveTenantEmailOrigins('tenant_ks')).toEqual({
      authOrigin: 'https://interdomestik.com',
      appOrigin: 'https://interdomestik.com',
    });
  });

  it.each([
    ['production', 'https://interdomestik.com'],
    ['preview', 'https://staging.interdomestik.com'],
  ])(
    'returns every %s tenant to the door and ignores any configured tenant host',
    (vercelEnv, door) => {
      stub({
        VERCEL: '1',
        VERCEL_ENV: vercelEnv,
        BETTER_AUTH_URL: door,
        KS_HOST: 'ks.interdomestik.com',
        MK_HOST: 'mk.staging.interdomestik.com',
      });
      for (const tenant of ['tenant_ks', 'tenant_mk', 'tenant_al', 'pilot-mk'] as const) {
        expect(resolveTenantEmailOrigins(tenant)).toEqual({ authOrigin: door, appOrigin: door });
      }
    }
  );

  it('keeps the production auth fallback only in production', () => {
    stub({ VERCEL_ENV: 'production' });
    expect(resolveTenantEmailOrigins('tenant_mk').authOrigin).toBe('https://interdomestik.com');
    stub({ VERCEL_ENV: 'preview' });
    expect(refusal()).toBe('missing_auth_origin');
  });

  it('returns a preview member to the preview deployment despite NODE_ENV=production', () => {
    stub({ VERCEL_ENV: 'preview', BETTER_AUTH_URL: STAGING });
    expect(resolveTenantEmailOrigins('tenant_ks')).toEqual({
      authOrigin: STAGING,
      appOrigin: STAGING,
    });
  });

  it('does not treat a non-production Vercel target as production', () => {
    stub({ VERCEL_ENV: 'production', VERCEL_TARGET_ENV: 'staging', BETTER_AUTH_URL: STAGING });
    expect(resolveTenantEmailOrigins('tenant_ks').appOrigin).toBe(STAGING);
  });

  it('honours the explicit deploy signal only without Vercel metadata', () => {
    stub({
      INTERDOMESTIK_DEPLOY_ENV: 'production',
      BETTER_AUTH_URL: 'https://www.interdomestik.com',
    });
    // Production links leave only from the door, never an alias.
    expect(refusal()).toBe('invalid_auth_origin');
    stub({ BETTER_AUTH_URL: 'https://interdomestik.com' });
    expect(resolveTenantEmailOrigins('tenant_ks').appOrigin).toBe('https://interdomestik.com');
    stub({ VERCEL_ENV: 'preview', BETTER_AUTH_URL: STAGING });
    expect(resolveTenantEmailOrigins('tenant_ks').appOrigin).toBe(STAGING);
  });

  it('serves a local E2E lane from its own loopback origin, never a tenant host', () => {
    stub({ BETTER_AUTH_URL: 'http://127.0.0.1:3310', NEXT_PUBLIC_APP_URL: STAGING });
    expect(resolveTenantEmailOrigins('tenant_ks').appOrigin).toBe('http://127.0.0.1:3310');
    stub({ KS_HOST: 'ks.127.0.0.1.nip.io:3310' });
    expect(resolveTenantEmailOrigins('tenant_ks').appOrigin).toBe('http://127.0.0.1:3310');
  });

  it.each([
    'https://user:secret@staging.example.test',
    '//staging.example.test',
    'javascript:alert(1)',
    'https://staging.example.test/members',
    'https://staging.example.test/?next=1',
    'https://staging.example.test/#x',
    'http://staging.example.test',
    'http://127.0.0.1.evil.test',
    'https://*.example.test',
    'https://a.example.test,b.example.test',
  ])('refuses the malformed auth origin %s', raw => {
    stub({ VERCEL_ENV: 'preview', BETTER_AUTH_URL: raw });
    expect(refusal()).toBe('invalid_auth_origin');
  });

  it.each([
    'https://www.interdomestik.com',
    'https://ida.interdomestik.com',
    'https://ks.interdomestik.com',
    'https://pilot.interdomestik.com',
    'https://app.interdomestik.com',
    'https://interdomestik.com',
  ])('refuses the production name %s as an origin outside production', origin => {
    stub({ VERCEL_ENV: 'preview', BETTER_AUTH_URL: origin });
    expect(refusal()).toBe('production_origin_outside_production');
  });
});
