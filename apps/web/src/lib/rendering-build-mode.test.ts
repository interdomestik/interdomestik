import {
  PHASE_ANALYZE,
  PHASE_DEVELOPMENT_SERVER,
  PHASE_EXPORT,
  PHASE_INFO,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
  PHASE_TEST,
} from 'next/constants.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hostedAuthHosts } from './auth/deployment-hosts';
import { assertRenderingBuildMode } from './rendering-build-mode';
import type { SettingsEnv } from './startup-settings/setting-rules';
import { completeProductionEnv } from './startup-settings/startup-settings.fixture';

vi.mock('@next/bundle-analyzer', () => ({ default: () => (config: unknown) => config }));
vi.mock('@sentry/nextjs', () => ({
  captureRequestError: vi.fn(),
  withSentryConfig: (config: unknown) => config,
}));
vi.mock('next-axiom', () => ({ withAxiom: (config: unknown) => config }));
vi.mock('next-intl/plugin', () => ({ default: () => (config: unknown) => config }));
vi.mock('./supabase-deployment.mjs', () => ({ validateSupabaseDeploymentSeparation: vi.fn() }));
vi.mock('../sentry.server.config', () => ({}));
vi.mock('../sentry.edge.config', () => ({}));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('SENTRY_VALIDATE_SOURCEMAPS', 'false');
  vi.stubEnv('INTERDOMESTIK_BUILT_PILOT_ENV', '[]');
  vi.stubEnv('NEXT_PUBLIC_BILLING_TEST_MODE', undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('rendering build mode assertion', () => {
  it.each([
    ['off', undefined],
    ['off', 'off'],
    ['report', 'report'],
  ])('accepts built %s with runtime %s', (built, runtime) => {
    expect(() => assertRenderingBuildMode(built, runtime)).not.toThrow();
  });

  it.each([
    ['off', 'report'],
    ['report', 'off'],
    ['report', undefined],
  ])('rejects built %s with runtime %s', (built, runtime) => {
    expect(() => assertRenderingBuildMode(built, runtime)).toThrow('does not match');
  });

  it.each([undefined, '', 'enforce', ' report ', 'Report', 'secret-ish-value'])(
    'rejects an absent or invalid compiled mode without exposing its value',
    built => {
      expect(() => assertRenderingBuildMode(built, 'off')).toThrow('Invalid compiled');
      expect(() => assertRenderingBuildMode(built, 'off')).not.toThrow('secret-ish-value');
    }
  );

  it.each(['', 'enforce', ' report ', 'Report', 'secret-ish-value'])(
    'rejects invalid runtime mode without exposing its value',
    runtime => {
      expect(() => assertRenderingBuildMode('off', runtime)).toThrow('Invalid CSP_NONCE_MODE');
      expect(() => assertRenderingBuildMode('off', runtime)).not.toThrow('secret-ish-value');
    }
  );
});

describe('Next rendering configuration', () => {
  it('refuses a production build that skipped the pilot manifest preflight', async () => {
    vi.stubEnv('INTERDOMESTIK_BUILT_PILOT_ENV', undefined);
    const { default: configureNext } = await import('../../next.config.mjs');

    expect(() => configureNext(PHASE_PRODUCTION_BUILD)).toThrow(
      'Missing INTERDOMESTIK_BUILT_PILOT_ENV. Run pnpm --filter @interdomestik/web build'
    );
  });

  it('accepts and binds a valid pilot manifest during a production build', async () => {
    const { default: configureNext } = await import('../../next.config.mjs');

    const config = configureNext(PHASE_PRODUCTION_BUILD);
    expect(config.env?.INTERDOMESTIK_BUILT_PILOT_ENV).toBe('[]');
  });

  it('refuses a stale empty manifest when the build resolves a refused public value', async () => {
    vi.stubEnv('NEXT_PUBLIC_BILLING_TEST_MODE', 'build-value');
    const { default: configureNext } = await import('../../next.config.mjs');

    expect(() => configureNext(PHASE_PRODUCTION_BUILD)).toThrow(
      'INTERDOMESTIK_BUILT_PILOT_ENV does not match the build environment'
    );
    expect(() => configureNext(PHASE_PRODUCTION_BUILD)).not.toThrow('build-value');
  });

  it('refuses a manifest containing a refused public name absent from the build', async () => {
    vi.stubEnv('INTERDOMESTIK_BUILT_PILOT_ENV', '["NEXT_PUBLIC_BILLING_TEST_MODE"]');
    const { default: configureNext } = await import('../../next.config.mjs');

    expect(() => configureNext(PHASE_PRODUCTION_BUILD)).toThrow(
      'INTERDOMESTIK_BUILT_PILOT_ENV does not match the build environment'
    );
  });

  it.each([
    PHASE_ANALYZE,
    PHASE_DEVELOPMENT_SERVER,
    PHASE_EXPORT,
    PHASE_INFO,
    PHASE_PRODUCTION_SERVER,
    PHASE_TEST,
  ])('allows %s without a pilot manifest', async phase => {
    vi.stubEnv('INTERDOMESTIK_BUILT_PILOT_ENV', undefined);
    const { default: configureNext } = await import('../../next.config.mjs');

    expect(() => configureNext(phase)).not.toThrow();
  });

  it.each([
    { raw: undefined, mode: 'off', enabled: true },
    { raw: 'off', mode: 'off', enabled: true },
    { raw: 'report', mode: 'report', enabled: false },
  ])('derives the build binding from actual CSP mode $raw', async ({ raw, mode, enabled }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-08T00:00:00Z'));
    vi.stubEnv('CSP_NONCE_MODE', raw);
    vi.stubEnv('INTERDOMESTIK_BUILT_CSP_NONCE_MODE', 'forged');
    vi.stubEnv('INTERDOMESTIK_BUILT_PILOT_ENV', '["NEXT_PUBLIC_BILLING_TEST_MODE"]');
    vi.stubEnv('NEXT_PUBLIC_BILLING_TEST_MODE', '1');
    const { default: configureNext } = await import('../../next.config.mjs');
    const config = configureNext(PHASE_PRODUCTION_BUILD);

    expect(config.cacheComponents).toBe(enabled);
    expect(config.env).toEqual({
      INTERDOMESTIK_BUILT_CSP_NONCE_MODE: mode,
      INTERDOMESTIK_BUILD_COPYRIGHT_YEAR: '2026',
      INTERDOMESTIK_BUILT_PILOT_ENV: '["NEXT_PUBLIC_BILLING_TEST_MODE"]',
    });
    expect(config.env).not.toHaveProperty('CSP_NONCE_MODE');
    expect(process.env.CSP_NONCE_MODE).toBe(raw);
    expect(config.output).toBe('standalone');
  });

  it.each([
    ['2026-12-31T23:30:00-02:00', '2027'],
    ['2027-01-01T00:30:00+02:00', '2026'],
  ])('binds the actual UTC build year at %s', async (clock, year) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(clock));
    vi.stubEnv('CSP_NONCE_MODE', 'off');
    vi.stubEnv('INTERDOMESTIK_BUILD_COPYRIGHT_YEAR', 'forged');

    const { default: configureNext } = await import('../../next.config.mjs');
    const config = configureNext(PHASE_PRODUCTION_BUILD);

    expect(config.env?.INTERDOMESTIK_BUILD_COPYRIGHT_YEAR).toBe(year);
  });

  it.each(['', 'enforce', ' report ', 'Report', 'secret-ish-value'])(
    'rejects invalid build mode instead of falling back',
    async raw => {
      vi.stubEnv('CSP_NONCE_MODE', raw);
      await expect(import('../../next.config.mjs')).rejects.toThrow('Invalid CSP_NONCE_MODE');
    }
  );
});

/** A production start sees these settings only: the gate's own test settings must not reach it. */
function stubProductionEnv(settings: SettingsEnv) {
  for (const name of Object.keys(process.env).filter(key =>
    /^(?:E2E_|SEED_|CRON_BYPASS_|DB_RLS_ROLE$)/u.test(key)
  ))
    vi.stubEnv(name, undefined);
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
}

describe('instrumentation mode guard', () => {
  it('refuses the pilot environment before testing the rendering mode or registering handlers', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('INTERDOMESTIK_PRODUCTION', '1');
    vi.stubEnv('IDENTITY_PUBLIC_SIGN_UP', 'open');
    vi.stubEnv('INTERDOMESTIK_BUILT_CSP_NONCE_MODE', 'off');
    vi.stubEnv('CSP_NONCE_MODE', 'report');
    const handlers = vi.spyOn(process, 'on');
    const exits = vi.spyOn(process, 'exit').mockImplementation(code => {
      throw new Error(`process exited ${String(code)}`);
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { register } = await import('../instrumentation');

    expect(() => register()).toThrow('process exited 1');
    expect(exits).toHaveBeenCalledWith(1);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('IDENTITY_PUBLIC_SIGN_UP'));
    expect(errors).not.toHaveBeenCalledWith(expect.stringContaining('CSP_NONCE_MODE'));
    expect(handlers).not.toHaveBeenCalled();
  });

  it('stops a node production start with a missing setting before registering handlers', async () => {
    const settings = { ...completeProductionEnv(hostedAuthHosts('production')[0]) };
    settings.SHARE_PACK_SECRET = undefined;
    stubProductionEnv(settings);
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('INTERDOMESTIK_BUILT_CSP_NONCE_MODE', 'off');
    vi.stubEnv('CSP_NONCE_MODE', 'off');
    const handlers = vi.spyOn(process, 'on');
    vi.spyOn(process, 'exit').mockImplementation(code => {
      throw new Error(`process exited ${String(code)}`);
    });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { register } = await import('../instrumentation');

    expect(() => register()).toThrow('process exited 1');
    expect(errors).toHaveBeenCalledWith(
      'Production release refuses to start: SHARE_PACK_SECRET (missing)'
    );
    expect(handlers).not.toHaveBeenCalled();
  });

  it.each(['nodejs', 'edge'])('preserves matching %s initialization', async runtime => {
    const settings = completeProductionEnv(hostedAuthHosts('production')[0]);
    stubProductionEnv(settings);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.stubEnv('NEXT_RUNTIME', runtime);
    vi.stubEnv('INTERDOMESTIK_BUILT_CSP_NONCE_MODE', 'report');
    vi.stubEnv('CSP_NONCE_MODE', 'report');
    const handlers = vi.spyOn(process, 'on').mockReturnValue(process);
    const { register, onRequestError } = await import('../instrumentation');
    const sentry = await import('@sentry/nextjs');

    expect(() => register()).not.toThrow();
    expect(handlers).toHaveBeenCalledTimes(runtime === 'nodejs' ? 2 : 0);
    expect(onRequestError).toBe(sentry.captureRequestError);
  });

  it('terminates a node runtime mismatch before registering handlers', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('INTERDOMESTIK_BUILT_CSP_NONCE_MODE', 'off');
    vi.stubEnv('CSP_NONCE_MODE', 'report');
    const handlers = vi.spyOn(process, 'on');
    const exits = vi.spyOn(process, 'exit').mockImplementation(code => {
      throw new Error(`process exited ${String(code)}`);
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { register, onRequestError } = await import('../instrumentation');
    const sentry = await import('@sentry/nextjs');

    expect(() => register()).toThrow('process exited 1');
    expect(exits).toHaveBeenCalledWith(1);
    expect(errors).toHaveBeenCalledWith(
      'CSP_NONCE_MODE does not match the compiled build; use a matching artifact.'
    );
    expect(handlers).not.toHaveBeenCalled();
    expect(onRequestError).toBe(sentry.captureRequestError);
  });

  it('rejects an edge runtime mismatch without using a process lifecycle API', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    vi.stubEnv('INTERDOMESTIK_BUILT_CSP_NONCE_MODE', 'off');
    vi.stubEnv('CSP_NONCE_MODE', 'report');
    const handlers = vi.spyOn(process, 'on');
    const exits = vi.spyOn(process, 'exit');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { register, onRequestError } = await import('../instrumentation');
    const sentry = await import('@sentry/nextjs');

    expect(() => register()).toThrow('does not match');
    expect(exits).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledWith(
      'CSP_NONCE_MODE does not match the compiled build; use a matching artifact.'
    );
    expect(handlers).not.toHaveBeenCalled();
    expect(onRequestError).toBe(sentry.captureRequestError);
  });
});
