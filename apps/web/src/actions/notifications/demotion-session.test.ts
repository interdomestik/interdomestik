// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';

import { officeAgentContactRequests } from '@interdomestik/database/schema';
import { PgDialect, type SelectedFields } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import { getTestInstance } from 'better-auth/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Reuse one Better Auth cookie across a stored-role change and run the production session,
// authority, action and inbox commands. The fixture replaces request headers and storage;
// Better Auth and the domain SQL both use SQLite in this test.

const state = vi.hoisted(() => ({
  cookie: '',
  auth: null as null | { api: { getSession: (args: unknown) => Promise<unknown> } },
  inbox: null as null | DatabaseSync,
}));

vi.mock('@/lib/auth', () => ({
  auth: { api: { getSession: (args: unknown) => state.auth!.api.getSession(args) } },
}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers(state.cookie ? { cookie: state.cookie } : {}),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: vi.fn(),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'en',
  getTranslations: async () => (key: string) => key,
}));
vi.mock('@sentry/nextjs', () => ({
  setTag: vi.fn(),
  withServerActionInstrumentation: (_name: string, _options: unknown, run: () => unknown) => run(),
}));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/auth/member-number-session-hook', () => ({ runMemberNumberSessionHook: vi.fn() }));
vi.mock('@/lib/auth/member-number-user-create-hook', () => ({
  runMemberNumberUserCreateHook: vi.fn(),
}));
vi.mock('@/lib/tenant/public-admission-tenant', () => ({
  resolvePublicAdmissionTenant: () => 'tenant_ks',
}));
vi.mock('@/lib/tenant/public-intake-admission', () => ({
  isPublicIntakeOpenForTenant: async () => true,
}));
// Legal acceptance is a separate gate with its own tests; here it is satisfied.
vi.mock('@interdomestik/domain-privacy/acceptance', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-privacy/acceptance')>()),
  readOwnAcceptanceState: async () => ({ accepted: true, missing: [] }),
}));

const inboxTx = vi.hoisted(() => {
  const dialect = {
    current: null as null | { sqlToQuery: (sql: unknown) => { sql: string; params: unknown[] } },
  };
  const run = (where: unknown, statement: (condition: string) => string) => {
    const query = dialect.current!.sqlToQuery(where);
    const params = Object.fromEntries(
      query.params.map((value, index) => [
        `$${index + 1}`,
        typeof value === 'boolean' ? Number(value) : (value as string | number | null),
      ])
    );
    // SQLite executes the scoped predicates. The real PostgreSQL RLS guard has its own proof.
    const condition = query.sql.replaceAll(
      "pg_catalog.row_security_active('public.office_agent_contact_requests'::pg_catalog.regclass)",
      '1'
    );
    return state.inbox!.prepare(statement(condition)).all(params) as Record<string, unknown>[];
  };
  const tx = {
    execute: (statement: unknown) => {
      const { sql } = dialect.current!.sqlToQuery(statement);
      if (!sql.includes("set_config('app.current_actor_id'")) throw new Error('unexpected SQL');
      return Promise.resolve([]);
    },
    select: (fields: SelectedFields) => {
      let where: unknown;
      const query = {
        from: (table: unknown) =>
          table === officeAgentContactRequests
            ? contactQuery.select(fields).from(officeAgentContactRequests)
            : query,
        leftJoin: () => query,
        where: (condition: unknown) => {
          where = condition;
          return query;
        },
        orderBy: () => query,
        limit: async (limit: number) =>
          run(
            where,
            condition =>
              `select * from notifications where ${condition} order by created_at desc limit ${Number(limit)}`
          ).map(row => ({
            id: row.id,
            tenantId: row.tenant_id,
            userId: row.user_id,
            type: row.type,
            title: row.title,
            content: row.content,
            actionUrl: row.action_url,
            isRead: row.is_read === 1,
            createdAt: new Date(String(row.created_at)),
            previewRestricted: null,
          })),
      };
      return query;
    },
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: (condition: unknown) => {
          if (JSON.stringify(values) !== '{"isRead":true}') throw new Error('unexpected update');
          const changed = run(
            condition,
            where => `update notifications set is_read = 1 where ${where} returning id`
          );
          return Object.assign(Promise.resolve({ count: changed.length }), {
            returning: async () => changed.map(row => ({ id: row.id })),
          });
        },
      }),
    }),
  };
  return { dialect, tx };
});

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: async (_authority: unknown, read: (tx: unknown) => unknown) =>
    read(inboxTx.tx),
}));

import { authRequestAuthority } from '@/lib/auth/auth-request-authority';
import { authConfig } from '@/lib/auth/config';
import { databaseHooks } from '@/lib/auth/hooks';
import { buildAuthProviders } from '@/lib/auth/providers';
import { userSchemaConfig } from '@/lib/auth/schema';

import { getNotifications, markAllAsRead, markAsRead } from '../notifications';

const contactQuery = drizzle.mock();
const BASE = 'http://interdomestik.localhost:3000';

async function createHarness() {
  return getTestInstance(
    {
      ...authConfig,
      baseURL: BASE,
      hooks: { before: authRequestAuthority },
      databaseHooks,
      user: {
        ...userSchemaConfig,
        additionalFields: {
          ...userSchemaConfig.additionalFields,
          branchId: { ...userSchemaConfig.additionalFields.branchId, required: false as const },
          memberNumber: {
            ...userSchemaConfig.additionalFields.memberNumber,
            required: false as const,
          },
          agentId: { ...userSchemaConfig.additionalFields.agentId, required: false as const },
          referralCode: {
            ...userSchemaConfig.additionalFields.referralCode,
            required: false as const,
          },
        },
      },
    },
    { disableTestUser: true }
  );
}

let harness: Awaited<ReturnType<typeof createHarness>>;
let userId = '';

const inboxRows = (ids: string[]) =>
  ids.length === 0
    ? []
    : (state
        .inbox!.prepare(
          `select id, is_read from notifications where id in (${ids.map(() => '?').join(', ')}) order by id`
        )
        .all(...ids) as { id: string; is_read: number }[]);

beforeAll(async () => {
  const { DatabaseSync: Sqlite } = await import('node:sqlite');
  inboxTx.dialect.current = new PgDialect() as unknown as typeof inboxTx.dialect.current;
  harness = await createHarness();
  state.auth = harness.auth as unknown as typeof state.auth;

  const signUp = await harness.auth.handler(
    new Request(`${BASE}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { host: new URL(BASE).host, origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'demoted-staff@example.test',
        password: 'password123',
        name: 'Demoted Staff',
        onboarding: { tenant: 'tenant_ks', mode: 'deferred' },
      }),
    })
  );
  expect(signUp.status, await signUp.clone().text()).toBe(200);
  state.cookie = signUp.headers
    .getSetCookie()
    .map(value => value.split(';', 1)[0])
    .join('; ');
  userId = ((await signUp.json()) as { user: { id: string } }).user.id;

  state.inbox = new Sqlite(':memory:');
  state.inbox.exec(`create table notifications (
    id text primary key, tenant_id text not null, user_id text not null, type text not null,
    title text not null, content text not null, action_url text, is_read integer not null,
    created_at text not null);
    create table office_agent_contact_requests (
      id text primary key, tenant_id text not null, office_notice_id text not null, outcome text
    )`);
  const insert = state.inbox.prepare(
    'insert into notifications values (?, ?, ?, ?, ?, ?, ?, 0, ?)'
  );
  const rows: [string, string, string, string | null, number][] = [
    ['staff-submitted', userId, 'staff_claim_submitted', '/staff/claims/c1', 1],
    ['staff-sla', userId, 'sla_warning', '/staff/claims/c2', 2],
    ['staff-assigned', userId, 'claim_assigned', '/staff/claims/c3', 3],
    ['seasonal', userId, 'sla_warning', '/dashboard', 4],
    ['ordinary', userId, 'membership_renewal', '/member/membership', 5],
    ['colleague', 'someone-else', 'staff_claim_submitted', '/staff/claims/c4', 6],
  ];
  for (const [id, owner, type, actionUrl, minute] of rows) {
    insert.run(id, 'tenant_ks', owner, type, id, id, actionUrl, `2026-12-08T09:0${minute}:00.000Z`);
  }
});

afterAll(() => state.inbox?.close());

/** A role change written straight to the user row, as the admin role command does. */
async function setStoredRole(role: string) {
  await harness.db.update({
    model: 'user',
    where: [{ field: 'id', value: userId }],
    update: { role },
  });
}

describe('inbox across a demotion with one Better Auth session cookie', () => {
  it('pins the production session options: no cookie cache, so every request reloads the user', () => {
    expect(authConfig).not.toHaveProperty('session');
    expect(buildAuthProviders({})).not.toHaveProperty('session');
    expect(buildAuthProviders({ IDENTITY_PUBLIC_SIGN_UP: 'open' })).not.toHaveProperty('session');
  });

  it('hides staff notices from the next request after the stored role becomes member', async () => {
    const cookie = state.cookie;
    await setStoredRole('staff');

    const asStaff = await getNotifications();
    expect(asStaff.map(row => row.id)).toEqual([
      'ordinary',
      'seasonal',
      'staff-assigned',
      'staff-sla',
      'staff-submitted',
    ]);

    await setStoredRole('member');
    expect(state.cookie).toBe(cookie);

    const asMember = await getNotifications();
    expect(asMember.map(row => row.id)).toEqual(['ordinary', 'seasonal']);

    expect(await markAsRead('staff-submitted')).toEqual({
      success: false,
      error: 'Notification not found',
    });
    expect(await markAsRead('seasonal')).toEqual({ success: true, notificationId: 'seasonal' });
    expect(await markAllAsRead()).toEqual({ success: true });

    expect(
      inboxRows([
        'colleague',
        'ordinary',
        'seasonal',
        'staff-assigned',
        'staff-sla',
        'staff-submitted',
      ])
    ).toEqual([
      { id: 'colleague', is_read: 0 },
      { id: 'ordinary', is_read: 1 },
      { id: 'seasonal', is_read: 1 },
      { id: 'staff-assigned', is_read: 0 },
      { id: 'staff-sla', is_read: 0 },
      { id: 'staff-submitted', is_read: 0 },
    ]);
  });
});
