// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/lib/auth/better-auth-local-mocks.test-support';

// The viewer tag through the real actions, wrapper, Billing portals and Better Auth over a local
// store, up to the requests and the reducer of the staff screen. Only database reads are mocked.
const request = vi.hoisted(() => ({ headers: new Headers() }));
const reads = vi.hoisted(() => ({
  staffLists: vi.fn(),
  reviewLists: vi.fn(),
  evaluateUpload: vi.fn(),
  readRecorded: vi.fn(),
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
vi.mock(
  '../../../../../packages/domain-membership-billing/src/member-import/staff-lists.server',
  () => ({ readStaffImports: reads.staffLists })
);
vi.mock(
  '../../../../../packages/domain-membership-billing/src/member-import/review-lists.server',
  () => ({ readReviewLists: reads.reviewLists })
);
vi.mock(
  '../../../../../packages/domain-membership-billing/src/member-import/portal-reads.server',
  () => ({ evaluateUpload: reads.evaluateUpload, readRecorded: reads.readRecorded })
);

import { seal } from '@/components/membership/member-import-sealed';
import type { ListAnswer } from '@/features/staff/member-import/staff-import-contract';
import { reduce } from '@/features/staff/member-import/staff-import-reducer';
import { perform, readImports } from '@/features/staff/member-import/staff-import-requests';
import { initialState, type State } from '@/features/staff/member-import/staff-import-state';
import * as authModule from '@/lib/auth';
import {
  PASSWORD,
  seedMember,
  signIn,
  type localAuth,
} from '@/lib/auth/better-auth-sqlite.test-support';
import { runAuthenticatedAction } from '@/lib/safe-action';
import { listReviewableImports } from './review';
import { listStaffImports } from './staff';

const { auth, sqlite: store } = authModule as unknown as ReturnType<typeof localAuth>;
const sqlite = store!;
const DAY = 24 * 60 * 60_000;
const url = (user: string) =>
  `postgresql://${user}:synthetic-test-password@127.0.0.1:5432/interdomestik_test`;
const entity = 'wp18-ks-entity';
const sheet = () => new File(['synthetic'], 'list.csv', { type: 'text/csv' });
const list = { listId: 'list-1', digest: 'd', recorded: 'submitted', current: 'pending' };

let accounts = 0;
let user: { id: string; email: string };
const sessionRows = () =>
  sqlite.prepare('select id, "expiresAt" from session where "userId"=?').all(user.id);
async function signInAgain() {
  request.headers = new Headers({ cookie: (await signIn(auth, user.email, PASSWORD)) ?? '' });
}

beforeEach(async () => {
  for (const [name, value] of Object.entries({
    INTERDOMESTIK_LOCAL_E2E: '1',
    PLAYWRIGHT: '1',
    REQUIRE_RLS_INTEGRATION: '1',
    DATABASE_URL: url('setup'),
    DATABASE_URL_RLS: url('interdomestik_e2e_runtime'),
    MEMBER_IMPORT_HMAC_KEY_V1: 'ab'.repeat(32),
  }))
    vi.stubEnv(name, value);
  for (const name of ['VERCEL', 'VERCEL_ENV', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'])
    vi.stubEnv(name, undefined);
  for (const read of Object.values(reads)) read.mockReset();
  reads.staffLists.mockResolvedValue({
    entities: [{ id: entity, name: 'Entity' }],
    submissions: [],
    hasMore: false,
  });
  reads.reviewLists.mockResolvedValue({ assigned: true, pending: [], history: [] });
  reads.evaluateUpload.mockResolvedValue({
    status: 'eligible',
    at: new Date(),
    shown: [{ digest: 'd', previous: null, assignmentId: 'assignment-1', capacity: null }],
    groups: [{ position: 1, rowCount: 1, label: { kind: 'direct' } }],
  });
  reads.readRecorded.mockResolvedValue(null);

  const email = `viewer-${(accounts += 1)}@example.test`;
  user = { email, id: await seedMember(auth, email) };
  sqlite.prepare("update user set role='staff' where id=?").run(user.id);
  await signInAgain();
});
afterEach(() => vi.unstubAllEnvs());

async function staffTag() {
  const answer = await listStaffImports({ page: 1 });
  if (!answer.success || !answer.data) throw new Error('expected a staff list');
  expect(answer.data.viewer).toMatch(/^[0-9a-f]{64}$/u);
  return answer.data.viewer;
}
const listed = (state: State, answer: ListAnswer) =>
  reduce(state, { type: 'listed', id: state.reading?.id ?? -1, answer });

describe('viewer tag and the session of the library', () => {
  it('stays the same when the library renews the session, and the screen keeps its file', async () => {
    // Past Better Auth's one-day refresh age, so the next ordinary action renews the row.
    sqlite.prepare('update session set "expiresAt"=?').run(Date.now() + 2 * DAY);
    const [before] = sessionRows();
    const first = await staffTag();
    const chosen = reduce(listed(initialState, await readImports(1)), {
      type: 'chooseFile',
      file: sheet(),
      viewer: first,
      entity,
      corrects: null,
    });
    expect(chosen.flow).toMatchObject({ at: 'choose', draft: { file: { name: 'list.csv' } } });

    await runAuthenticatedAction(() => Promise.resolve('done'));
    const [after] = sessionRows();
    expect(after.id).toBe(before.id);
    expect(Number(after.expiresAt)).toBeGreaterThan(Number(before.expiresAt));
    expect(await staffTag()).toBe(first);
    const resumed = listed(reduce(chosen, { type: 'resume' }), await readImports(1));
    expect(resumed.flow).toEqual(chosen.flow);
    expect(resumed.sessions).toBe(chosen.sessions);
  });

  // The native file input is proved in StaffMemberImport.scope.test.tsx and in the browser spec.
  it('changes with a new sign-in of the same user, and the reducer forgets the file', async () => {
    const first = await staffTag();
    const chosen = reduce(listed(initialState, await readImports(1)), {
      type: 'chooseFile',
      file: sheet(),
      viewer: first,
      entity,
      corrects: null,
    });
    await signInAgain();
    expect(await staffTag()).not.toBe(first);
    const resumed = listed(reduce(chosen, { type: 'resume' }), await readImports(1));
    expect(resumed.flow).toMatchObject({
      at: 'choose',
      draft: { file: null },
      note: 'sessionChanged',
    });
  });

  it('changes with the role under one live session', async () => {
    const first = await staffTag();
    sqlite.prepare("update user set role='tenant_admin' where id=?").run(user.id);
    const answer = await listReviewableImports({ pendingPage: 1, historyPage: 1 });
    if (!answer.success || !answer.data) throw new Error('expected review lists');
    expect(answer.data.viewer).toMatch(/^[0-9a-f]{64}$/u);
    expect(answer.data.viewer).not.toBe(first);
    expect(sessionRows()).toHaveLength(1);
  });
});

describe('the requests of the staff screen over the real answers', () => {
  it('reads the tag from check, submission, outcome and format, always the same', async () => {
    const viewer = await staffTag();
    const source = { file: sheet(), entity, predecessor: null };
    const { answer: checked } = await perform({ id: 1, after: 0, kind: 'check', source });
    if (checked.status !== 'eligible') throw new Error(checked.status);
    expect(checked.viewer).toBe(viewer);
    const { key, intent, proof } = checked.ready;
    const sent = seal({ ...source, key, intent });

    const outcome = await perform({ id: 2, after: 0, kind: 'outcome', sent });
    expect(outcome.answer).toEqual({ status: 'unknown', viewer });
    // The receipt is already there, so the submission answers without a write.
    reads.readRecorded.mockResolvedValue([list]);
    const submitted = await perform({ id: 3, after: 0, kind: 'write', sent, proof, first: source });
    expect(submitted.answer).toMatchObject({ status: 'found', kind: 'recorded', viewer });
    reads.evaluateUpload.mockResolvedValue({ status: 'format', preview: { ok: false, lines: [] } });
    const format = await perform({ id: 4, after: 0, kind: 'check', source });
    expect(format.answer).toMatchObject({ status: 'format', viewer });
  });

  it('refuses without a tag when the key is absent', async () => {
    vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', undefined);
    const answer = await listStaffImports({ page: 1 });
    expect(answer).toMatchObject({ success: false, code: 'SERVICE_UNAVAILABLE' });
    expect(JSON.stringify(answer)).not.toContain('viewer');
    expect(await readImports(1)).toEqual({ status: 'failed', code: 'unavailable' });
  });
});
