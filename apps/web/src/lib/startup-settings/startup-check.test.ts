// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { hostedAuthHosts } from '../auth/deployment-hosts';
import { OWN_SECRETS, REQUIRED_NAMES } from './hosted-settings';
import type { SettingsEnv } from './setting-rules';
import { assertStartupSettings, REPORT_PREFIX, startupSettingsReport } from './startup-check';
import { completeProductionEnv, OTHER_REF } from './startup-settings.fixture';

const DOOR = hostedAuthHosts('production')[0];
const complete = completeProductionEnv(DOOR);
const start = (env: SettingsEnv, built: SettingsEnv = {}) => {
  const print = vi.fn<(line: string) => void>();
  return { print, run: () => assertStartupSettings(env, built, print) };
};

describe('production start', () => {
  it('starts with a complete environment and prints one report without a secret', () => {
    const { print, run } = start(complete);
    expect(run).not.toThrow();
    expect(print).toHaveBeenCalledTimes(1);
    const line = print.mock.calls[0][0];
    expect(JSON.parse(line.slice(REPORT_PREFIX.length))).toMatchObject({
      release: 'production',
      door: `https://${DOOR}`,
      signInHosts: [DOOR],
      publicTenant: 'tenant_mk',
      tenantLogin: 'interdomestik_runtime_rls',
      problems: [],
    });
    const hidden = [
      ...OWN_SECRETS,
      'DATABASE_URL',
      'DATABASE_URL_RLS',
      'SUPABASE_SERVICE_ROLE_KEY',
      'UPSTASH_REDIS_REST_TOKEN',
      'RESEND_API_KEY',
    ];
    for (const name of hidden) expect(line).not.toContain(complete[name]);
  });

  it.each(REQUIRED_NAMES)('refuses to start without %s', name => {
    expect(start({ ...complete, [name]: undefined }).run).toThrow(`${name} (missing)`);
    expect(start({ ...complete, [name]: '   ' }).run).toThrow(name);
  });

  it.each([
    ['SHARE_PACK_SECRET', complete.BETTER_AUTH_SECRET, 'same value as another secret'],
    ['CLAIM_UPLOAD_INTENT_SECRET', complete.SHARE_PACK_SECRET, 'same value as another secret'],
    ['CRON_SECRET', complete.CRON_SECRET?.slice(0, 31), 'too short'],
    ['CRON_SECRET', 'a'.repeat(64), 'placeholder'],
    ['BETTER_AUTH_SECRET', `change-me-${complete.CRON_SECRET}`, 'placeholder'],
    ['BETTER_AUTH_SECRET', ` ${complete.BETTER_AUTH_SECRET}`, 'malformed'],
    ['BETTER_AUTH_URL', 'https://staging.interdomestik.com', 'host not trusted'],
    ['BETTER_AUTH_URL', `http://${DOOR}`, 'malformed'],
    ['BETTER_AUTH_URL', `https://${DOOR}/sq`, 'malformed'],
    ['NEXT_PUBLIC_APP_URL', 'https://evil.example.test', 'host not trusted'],
    ['BETTER_AUTH_TRUSTED_ORIGINS', `https://${DOOR},https://x.vercel.app`, 'host not trusted'],
    ['DEFAULT_PUBLIC_TENANT_ID', 'kosovo', 'malformed'],
    ['DEFAULT_PUBLIC_TENANT_ID', 'tenant_ks', 'not the pilot entity'],
    ['NEXT_PUBLIC_SUPABASE_EVIDENCE_BUCKET', 'Invalid Bucket Name', 'malformed'],
    ['NEXT_PUBLIC_SUPABASE_EVIDENCE_BUCKET', ' claim-evidence', 'malformed'],
    ['NEXT_PUBLIC_SUPABASE_POLICY_BUCKET', 'Invalid Bucket Name', 'malformed'],
    ['INTERDOMESTIK_DEPLOY_ENV', 'Production', 'malformed'],
    ['SUPABASE_PRODUCTION_PROJECT_REF', OTHER_REF, 'other project'],
    ['NEXT_PUBLIC_SUPABASE_URL', 'https://db.example.test', 'malformed'],
    ['SUPABASE_SERVICE_ROLE_KEY', complete.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'same value'],
    ['DATABASE_URL_RLS', complete.DATABASE_URL, 'same login as the privileged address'],
    ['DATABASE_URL', complete.DATABASE_URL?.replace(':6543', ':5432'), 'transaction pooler'],
    ['DATABASE_URL', 'postgresql://postgres:x@127.0.0.1:6543/postgres', 'other project'],
    ['DATABASE_URL', 'not a url', 'malformed'],
    ['DATABASE_URL_RLS', complete.DATABASE_URL_RLS?.replace(/postgres$/u, 'other'), 'database'],
    ['DATABASE_URL_RLS', `${complete.DATABASE_URL_RLS}?database=other`, 'malformed'],
    ['DATABASE_URL_RLS', `${complete.DATABASE_URL_RLS}?user=postgres`, 'malformed'],
    ['UPSTASH_REDIS_REST_URL', 'http://limiter.example.test', 'malformed'],
    ['RESEND_FROM_EMAIL', 'nobody', 'malformed'],
    ['SENTRY_DSN', 'sentry', 'malformed'],
  ])('refuses %s with a wrong value and names only the setting', (name, value, reason) => {
    const { run } = start({ ...complete, [name]: value });
    expect(run).toThrow(name);
    expect(run).toThrow(reason);
    if (value && value.length > 12) expect(run).not.toThrow(value);
  });

  it.each([
    ['a@b.co', true],
    ['a@b.c.d', true],
    ['a@b..c', true],
    ['a@..c', true],
    ['a@.b.c', true],
    ['a@b.c.', true],
    ['Name <a@b.co>', true],
    ['<<a@b.co>', false],
    ['<a@b.co>', false],
    ['a@b', false],
    ['a@bc.', false],
    ['a@.bc', false],
    ['a@.', false],
    ['@b.co', false],
    ['a@@b.co', false],
    ['a@b c.de', false],
    ['a@b.co ', false],
    ['Name <a@b>', false],
    ['Name\n<a@b..c>', true],
    ['Name <>', false],
    ['Name <a@b.co>>', false],
    ['Name <<a@b.co>', false],
    ['Name a@b.co', false],
    ['Name <a@b.co> x', false],
    [`a@${'b.'.repeat(5000)}@`, false],
    [`Name <a@${'b.'.repeat(5000)}@>`, false],
  ])('reads the sender address %j as valid: %s', (value, valid) => {
    const { problems } = startupSettingsReport(
      { ...complete, RESEND_FROM_EMAIL: value },
      'production'
    );
    expect(problems.some(problem => problem.name === 'RESEND_FROM_EMAIL')).toBe(!valid);
  });

  it.each(['E2E_PASSWORD', 'SEED_TARGET_CONFIRM', 'CRON_BYPASS_SECRET_IN_DEV', 'DB_RLS_ROLE'])(
    'refuses the test or developer setting %s',
    name => {
      expect(start({ ...complete, [name]: '1' }).run).toThrow(`${name} (not allowed)`);
      expect(start({ ...complete, [name]: '' }).run).not.toThrow();
    }
  );

  it.each(['NEXT_PUBLIC_APP_URL', 'NEXT_PUBLIC_SENTRY_DSN'] as const)(
    'uses the compiled %s when the server has none, and refuses a different one',
    name => {
      const without = { ...complete, [name]: undefined };
      expect(start(without, { [name]: complete[name] }).run).not.toThrow();
      expect(start(without).run).toThrow(`${name} (missing)`);
      expect(start(complete, { [name]: 'https://www.example.test' }).run).toThrow(
        `${name} (differs from the build)`
      );
    }
  );

  it('accepts a named bucket, and refuses a build that writes to another one', () => {
    const name = 'NEXT_PUBLIC_SUPABASE_EVIDENCE_BUCKET';
    expect(start({ ...complete, [name]: 'claim-evidence' }).run).not.toThrow();
    expect(start(complete, { [name]: 'claim-evidence' }).run).not.toThrow();
    expect(start(complete, { [name]: 'old-evidence' }).run).toThrow(
      `${name} (differs from the build)`
    );
    const custom = { ...complete, [name]: 'mk-evidence' };
    expect(start(custom).run).not.toThrow();
    expect(start(custom, { [name]: '' }).run).toThrow(`${name} (differs from the build)`);
    expect(start(complete, { [name]: '' }).run).not.toThrow();
    expect(start(complete, { [name]: 'Invalid Bucket Name' }).run).toThrow(`${name} (malformed)`);
  });
});

describe('other releases', () => {
  it('staging prints its problems and starts', () => {
    const { print, run } = start({ VERCEL: '1', VERCEL_ENV: 'preview' });
    expect(run).not.toThrow();
    const report = JSON.parse(print.mock.calls[0][0].slice(REPORT_PREFIX.length));
    expect(report.release).toBe('staging');
    expect(report.problems).toContainEqual({ name: 'CRON_SECRET', reason: 'missing' });
  });

  it('staging names its own project, never the production one', () => {
    const env = { ...complete, INTERDOMESTIK_DEPLOY_ENV: 'staging' };
    const names = (reported: SettingsEnv) =>
      startupSettingsReport(reported, 'staging').problems.map(problem => problem.name);
    expect(names(env)).toContain('SUPABASE_PRODUCTION_PROJECT_REF');
    expect(names({ ...env, SUPABASE_PRODUCTION_PROJECT_REF: OTHER_REF })).not.toContain(
      'SUPABASE_PRODUCTION_PROJECT_REF'
    );
  });

  it('a local or test run is not checked', () => {
    const url = 'postgresql://postgres:x@127.0.0.1:5432/postgres';
    const env = { NODE_ENV: 'test', DATABASE_URL: url, DATABASE_URL_RLS: url };
    const { print, run } = start(env);
    expect(run).not.toThrow();
    expect(print).not.toHaveBeenCalled();
  });
});
