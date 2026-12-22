// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hoisted } from '@/app/api/auth/[...all]/route.test-support';
import { GET } from '@/app/api/auth/[...all]/route';
import { getSessionSafe } from '@/components/shell/session';
import { managedSessionBridge, readManagedRuntime } from './wp18-e2e-session-bridge.server';

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({ headers: async () => request.headers }));

const RUNTIME =
  'postgresql://interdomestik_e2e_runtime:runtime-test-password@127.0.0.1:5432/interdomestik_test';
const SETUP = 'postgresql://setup:setup-test-password@127.0.0.1:5432/interdomestik_test';
const run = randomUUID();
const at = '2026-12-22T06:00:00.000Z';
const session = {
  session: { id: 's-1', userId: 'u-1', createdAt: at, updatedAt: at, expiresAt: at },
  user: {
    id: 'u-1',
    name: 'Synthetic',
    email: 'synthetic@example.test',
    emailVerified: true,
    createdAt: at,
    updatedAt: at,
    role: 'staff',
    tenantId: 'tenant_ks',
    branchId: null,
    agentId: null,
    memberNumber: null,
    referralCode: null,
    tenantClassificationPending: false,
  },
};
const headers = new Headers({ host: 'ks.test:3000', cookie: 'a=b', 'x-extra': 'private' });

let directory: string;
let server: Server;
let answer: (request: Record<string, unknown>) => string | null;
const requests: Record<string, unknown>[] = [];
const open = new Set<Socket>();

function managed(patch: Record<string, string | undefined> = {}) {
  const env = {
    WP18_MANAGED_RUNTIME_ONLY: '1',
    WP18_MANAGED_RUN_ID: run,
    WP18_MANAGED_SOCKET: path.join(directory, 's'),
    INTERDOMESTIK_LOCAL_E2E: '1',
    PLAYWRIGHT: '1',
    REQUIRE_RLS_INTEGRATION: '1',
    DATABASE_URL: RUNTIME,
    DATABASE_URL_RLS: RUNTIME,
    E2E_DATABASE_URL: undefined,
    E2E_DATABASE_URL_RLS: undefined,
    DB_RLS_ROLE: undefined,
    NEXT_PUBLIC_SUPABASE_URL: undefined,
    SUPABASE_URL: undefined,
    VERCEL: undefined,
    VERCEL_ENV: undefined,
    INTERDOMESTIK_DEPLOY_ENV: undefined,
    ...patch,
  };
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

beforeEach(async () => {
  requests.length = 0;
  answer = request =>
    JSON.stringify(
      request.operation === 'session'
        ? { operation: 'session', run, session }
        : { operation: 'tenant', run, tenant: 'tenant_ks' }
    );
  directory = mkdtempSync(path.join(tmpdir(), 'wp18-'));
  server = createServer({ allowHalfOpen: true }, socket => {
    open.add(socket);
    let text = '';
    socket.on('error', () => undefined);
    socket.on('data', chunk => (text += chunk.toString('utf8')));
    socket.on('end', () => {
      const request = JSON.parse(text);
      requests.push(request);
      const reply = answer(request);
      if (reply !== null) socket.end(reply);
    });
  });
  await new Promise<void>(resolve => server.listen(path.join(directory, 's'), resolve));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const socket of open) socket.destroy();
  open.clear();
  await new Promise(resolve => server.close(resolve));
  rmSync(directory, { recursive: true, force: true });
});

describe('managed fixture session bridge', () => {
  it('is absent without the explicit flag, whatever else is configured', () => {
    managed({ WP18_MANAGED_RUNTIME_ONLY: undefined });
    expect(managedSessionBridge()).toBeNull();
    managed({ WP18_MANAGED_RUNTIME_ONLY: 'true' });
    expect(managedSessionBridge()).toBeNull();
  });

  it('forwards only the operation, run, host and cookie, and returns no bearer token', async () => {
    managed();
    const bridge = managedSessionBridge()!;
    const found = await bridge.session(headers);
    expect(found).toMatchObject({
      user: { id: 'u-1', role: 'staff', tenantId: 'tenant_ks' },
      session: { id: 's-1', token: '', expiresAt: new Date(at) },
    });
    expect(await bridge.activeTenant(headers)).toBe('tenant_ks');
    expect(requests).toEqual(
      ['session', 'tenant'].map(operation => ({
        operation,
        run,
        host: 'ks.test:3000',
        cookie: 'a=b',
      }))
    );
  });

  it('keeps an absent session and an inactive tenant as null', async () => {
    managed();
    answer = ({ operation }) =>
      JSON.stringify(
        operation === 'session'
          ? { operation, run, session: null }
          : { operation, run, tenant: null }
      );
    expect(await managedSessionBridge()!.session(headers)).toBeNull();
    expect(await managedSessionBridge()!.activeTenant(headers)).toBeNull();
  });

  it.each<[string, () => string]>([
    ['another run', () => JSON.stringify({ operation: 'session', run: randomUUID(), session })],
    ['another operation', () => JSON.stringify({ operation: 'tenant', run, tenant: 'tenant_ks' })],
    ['malformed text', () => 'not json'],
    ['an empty reply', () => ''],
    [
      'an extra session field',
      () =>
        JSON.stringify({
          operation: 'session',
          run,
          session: { ...session, user: { ...session.user, password: 'x' } },
        }),
    ],
    ['an oversized reply', () => 'x'.repeat(17 * 1024)],
  ])('rejects %s', async (_name, reply) => {
    managed();
    answer = reply;
    await expect(managedSessionBridge()!.session(headers)).rejects.toThrow();
  });

  it('fails closed when the socket is unavailable or silent', async () => {
    managed({ WP18_MANAGED_SOCKET: path.join(directory, 'missing') });
    await expect(managedSessionBridge()!.session(headers)).rejects.toThrow('transport failed');
    managed();
    answer = () => null;
    const started = Date.now();
    await expect(managedSessionBridge()!.session(headers)).rejects.toThrow('transport failed');
    expect(Date.now() - started).toBeGreaterThanOrEqual(2_900);
  }, 10_000);

  it.each<[string, Record<string, string | undefined>]>([
    ['a missing runtime URL', { DATABASE_URL_RLS: undefined }],
    ['a setup login in the admin slot', { DATABASE_URL: SETUP }],
    ['a setup login in both slots', { DATABASE_URL: SETUP, DATABASE_URL_RLS: SETUP }],
    ['a retained harness URL', { E2E_DATABASE_URL: SETUP }],
    ['a role switch', { DB_RLS_ROLE: 'interdomestik_runtime_rls' }],
    ['no role assertion', { REQUIRE_RLS_INTEGRATION: undefined }],
    ['a runtime outside local E2E', { INTERDOMESTIK_LOCAL_E2E: undefined }],
    ['a production signal', { VERCEL_ENV: 'production' }],
    ['a relative socket', { WP18_MANAGED_SOCKET: 'socket' }],
    ['a malformed run', { WP18_MANAGED_RUN_ID: 'run' }],
  ])('refuses %s instead of falling back to the direct reader', async (_name, patch) => {
    managed(patch);
    expect(() => readManagedRuntime()).toThrow();
    await expect(managedSessionBridge()!.session(headers)).rejects.toThrow();
    expect(requests).toEqual([]);
  });
});

describe('managed readers of the shell and the auth GET', () => {
  const url = 'http://ks.test:3000/api/auth/get-session?disableCookieCache=true';
  const cookie = () => `better-auth.session_token=${randomUUID()}`;

  beforeEach(() => {
    hoisted.handlerGET.mockReset().mockResolvedValue(Response.json({ direct: true }));
    hoisted.enforceRateLimit.mockReset().mockResolvedValue(null);
  });

  it('serves the shell from the socket and reads a failed socket as no session', async () => {
    managed();
    request.headers = new Headers({ host: 'ks.test:3000', cookie: cookie() });
    expect(await getSessionSafe('test')).toMatchObject({ user: { id: 'u-1' } });
    managed({ WP18_MANAGED_SOCKET: path.join(directory, 'missing') });
    request.headers = new Headers({ host: 'ks.test:3000', cookie: cookie() });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await getSessionSafe('test')).toBeNull();
  });

  it('answers get-session through the socket, and 503 when it fails', async () => {
    managed();
    const read = () => GET(new Request(url, { headers: { cookie: cookie() } }));
    const active = await read();
    expect(active.headers.get('cache-control')).toBe('no-store');
    expect(await active.json()).toMatchObject({ session: { id: 's-1', token: '' } });

    managed({ WP18_MANAGED_SOCKET: path.join(directory, 'missing') });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await read()).status).toBe(503);
    expect(hoisted.handlerGET).not.toHaveBeenCalled();
  });

  it('keeps the ordinary handler for every other mode and path', async () => {
    managed({ WP18_MANAGED_RUNTIME_ONLY: undefined });
    expect(await (await GET(new Request(url))).json()).toEqual({ direct: true });
    managed();
    await GET(new Request('http://ks.test:3000/api/auth/ok'));
    expect(hoisted.handlerGET).toHaveBeenCalledTimes(2);
    expect(requests).toEqual([]);
  });
});
