// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/lib/auth/better-auth-local-mocks.test-support';

// The staff and the review import actions through the real wrapper, registrar and Better Auth over a local store.
// Triggers log every write of a session row, so a refresh that keeps the row count is seen too.
const request = vi.hoisted(() => ({ headers: new Headers() }));
const portals = vi.hoisted(() => ({
  staff: { list: vi.fn(), preview: vi.fn(), submit: vi.fn(), outcome: vi.fn() },
  review: { list: vi.fn(), review: vi.fn(), decide: vi.fn(), outcome: vi.fn() },
}));
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(request.headers),
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), setUser: vi.fn(), setTag: vi.fn() }));
vi.mock('@/lib/auth', async () => {
  const { localAuth } = await import('@/lib/auth/better-auth-sqlite.test-support');
  return localAuth({ store: 'drizzle-sqlite' });
});
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  readActiveTenantId: (tenant: string) => Promise.resolve(tenant),
}));
vi.mock('@interdomestik/database/db', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database/db')>()),
  assertRlsConnectionRoleReady: () => Promise.resolve(),
}));
vi.mock('@interdomestik/domain-membership-billing/member-import/portal', () => {
  type Opened = { live(a: unknown): unknown; authority: unknown };
  const open =
    (portal: Record<string, (input: unknown) => unknown>) =>
    ({ live, authority }: Opened) =>
      Object.fromEntries(
        Object.entries(portal).map(([name, answer]) => [
          name,
          // Every portal operation reads the live session again before it answers.
          async (input: unknown) => {
            await live(authority);
            return answer(input);
          },
        ])
      );
  return {
    openStaffImportPortal: open(portals.staff),
    openImportReviewPortal: open(portals.review),
  };
});

import * as authModule from '@/lib/auth';
import {
  PASSWORD,
  seedMember,
  signIn,
  type localAuth,
} from '@/lib/auth/better-auth-sqlite.test-support';
import { defineAction, runAuthenticatedAction } from '@/lib/safe-action';
import { z } from 'zod';
import {
  decideMemberImport,
  getReviewOutcome,
  listReviewableImports,
  reviewMemberImport,
} from './review';
import {
  getStaffImportOutcome,
  listStaffImports,
  previewAssignedImport,
  submitMemberImport,
} from './staff';

const { auth, sqlite: store } = authModule as unknown as ReturnType<typeof localAuth>;
const sqlite = store!;
const DAY = 24 * 60 * 60_000;
const url = (user: string) =>
  `postgresql://${user}:synthetic-test-password@127.0.0.1:5432/interdomestik_test`;

function form(fields: Record<string, string>) {
  const data = new FormData();
  data.set('file', new File(['synthetic'], 'list.csv', { type: 'text/csv' }));
  data.set('entity', 'entity');
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}
const retained = { key: 'key', intent: 'intent' };
const attempt = { ...retained, proof: 'proof', verified: 'yes' };
const staffOperations = [
  ['list', () => listStaffImports({ page: 1 })],
  ['preview', () => previewAssignedImport(undefined, form({ mode: 'new' }))],
  ['renewal', () => previewAssignedImport(undefined, form({ mode: 'renew', ...retained }))],
  ['submit', () => submitMemberImport(undefined, form(attempt))],
  ['submit replay', () => submitMemberImport(undefined, form(attempt))],
  ['outcome', () => getStaffImportOutcome(undefined, form(retained))],
] as const;
const target = { entity: 'entity', listId: 'list' };
const rejected = { ...target, choice: 'rejected', reason: 'duplicate' } as const;
const decision = { ...rejected, ...retained, proof: 'proof', confirmed: true } as const;
const reviewOperations = [
  ['list', () => listReviewableImports({ pendingPage: 1, historyPage: 1 })],
  ['load', () => reviewMemberImport({ mode: 'load', ...target })],
  ['prepare', () => reviewMemberImport({ mode: 'prepare', ...rejected, view: 'view' })],
  ['renewal', () => reviewMemberImport({ mode: 'renew', ...rejected, ...retained })],
  ['decision', () => decideMemberImport(decision)],
  ['decision replay', () => decideMemberImport(decision)],
  ['outcome', () => getReviewOutcome({ ...rejected, ...retained })],
] as const;
const ordinary = defineAction({
  name: 'test.ordinary',
  basis: { kind: 'role', roles: ['staff'] },
  subject: { type: 'none' },
  input: z.strictObject({}),
  handler: () => Promise.resolve('done'),
});

const sessions = () => sqlite.prepare('select * from session order by id').all();
const writes = () =>
  sqlite
    .prepare('select operation from session_writes')
    .all()
    .map(row => row.operation);

sqlite.exec(
  'create table session_writes (operation text not null);' +
    ['insert', 'update', 'delete']
      .map(
        operation =>
          `create trigger log_${operation} after ${operation} on session
           begin insert into session_writes values ('${operation}'); end;`
      )
      .join('')
);

let accounts = 0;
beforeEach(async () => {
  for (const [name, value] of Object.entries({
    INTERDOMESTIK_LOCAL_E2E: '1',
    PLAYWRIGHT: '1',
    REQUIRE_RLS_INTEGRATION: '1',
    DATABASE_URL: url('setup'),
    DATABASE_URL_RLS: url('interdomestik_e2e_runtime'),
  }))
    vi.stubEnv(name, value);
  for (const name of ['VERCEL', 'VERCEL_ENV', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'])
    vi.stubEnv(name, undefined);
  for (const answer of Object.values(portals).flatMap(portal => Object.values(portal)))
    answer.mockReset().mockResolvedValue({ ok: true, value: { status: 'unknown' } });

  const email = `staff-${(accounts += 1)}@example.test`;
  const id = await seedMember(auth, email);
  sqlite.prepare("update user set role='staff' where id=?").run(id);
  request.headers = new Headers({ cookie: (await signIn(auth, email, PASSWORD)) ?? '' });
  // A remembered session of seven days that is past Better Auth's one-day refresh age.
  sqlite.prepare('update session set "expiresAt"=?').run(Date.now() + 2 * DAY);
  sqlite.exec('delete from session_writes');
});
afterEach(() => vi.unstubAllEnvs());

async function expectNoSessionWrite(run: () => Promise<unknown>) {
  const before = sessions();
  expect(await run()).toMatchObject({ success: true });
  expect(writes()).toEqual([]);
  expect(sessions()).toEqual(before);
}

describe('session rows and the member import actions', () => {
  it.each(staffOperations)('writes no session row: staff %s', (_name, run) =>
    expectNoSessionWrite(run)
  );

  it.each(reviewOperations)('writes no session row: review %s', (_name, run) => {
    sqlite.exec("update user set role='tenant_admin' where role='staff'");
    return expectNoSessionWrite(run);
  });

  it.each([
    ['an ordinary action', () => ordinary({})],
    ['a legacy action', () => runAuthenticatedAction(() => Promise.resolve('done'))],
  ])('still refreshes the same session for %s', async (_name, run) => {
    expect(await run()).toEqual({ success: true, data: 'done' });
    // This update keeps the number of rows, so a count alone cannot see it.
    expect(writes()).toEqual(['update']);
  });
});
