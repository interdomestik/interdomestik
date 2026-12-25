// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CASE_MARKER,
  describePilotRoles,
  removePilotRoles,
  seedPilotRoles,
  type Actor,
  type CaseKey,
} from './pilot-role-matrix.fixture';

// WP-16: what each of the five pilot roles reads of a member's case, on a real database under the
// restricted role. Runner: pnpm db:rls:test:staff-detail (scripts/run-staff-detail-rls.mjs).
// Only the sign-in is replaced: each reader gets the session and authority of the actor under test.
const enabled = process.env.S8_STAFF_DETAIL_DB_PROOF === '1';

const signedIn = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/lib/privacy/require-member-acceptance', () => {
  const admission = () => Promise.resolve({ ok: true, authorized: signedIn.current });
  return { requireAdmittedMember: admission, resolveMemberAcceptanceForRequest: admission };
});
vi.mock('@/lib/auth', () => ({ auth: {} }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('@sentry/nextjs', () => ({
  setTag: vi.fn(),
  withServerActionInstrumentation: (_name: string, _options: unknown, run: () => unknown) => run(),
}));

const BOTH = ['legacy', 'shared'];
type Reads = { claim: boolean; documents: string[]; messages: string[]; usage: number | null };
const nothing: Reads = { claim: false, documents: [], messages: [], usage: null };
const owner: Reads = { claim: true, documents: BOTH, messages: ['public'], usage: 1 };
const f = describePilotRoles(`wp16-${process.env.S8_STAFF_DETAIL_RUN_TOKEN ?? 'unset'}`);
type ActorKey = keyof typeof f.actors;

const EXPECTED: Record<CaseKey, Partial<Record<ActorKey, Partial<Reads>>>> = {
  submitted: {
    employee: owner,
    staff: { claim: true, documents: BOTH, messages: ['public', 'internal'], usage: 1 },
    // Answer 27 c: a branch manager reads the case facts of the own branch, never its content.
    branchManager: { claim: true, documents: [], messages: [], usage: 1 },
    // No office administration screen shows the allowance.
    admin: { claim: true, documents: BOTH, messages: ['public', 'internal'], usage: null },
  },
  draft: {
    employee: owner,
    // Whether a branch manager sees the facts of a draft is not decided (answer 27 b names staff),
    // so only the content rule is held here. The decided line for staff is the default: nothing.
    branchManager: { documents: [], messages: [], usage: null },
    admin: { claim: true, documents: BOTH, messages: ['public', 'internal'], usage: null },
  },
  // The same roles in the other tenant read their own case; the home roles read nothing of it.
  foreign: {
    foreignMember: { ...owner, usage: null },
    foreignStaff: { claim: true, documents: BOTH, messages: ['public', 'internal'], usage: null },
    foreignManager: { claim: true, documents: [], messages: [], usage: null },
    foreignAdmin: { claim: true, documents: BOTH, messages: ['public', 'internal'], usage: null },
  },
};

async function openReaders() {
  const { db } = await import('@interdomestik/database');
  const { mintTestTenantAuthority } =
    await import('@interdomestik/database/testing/tenant-authority');
  const { getStaffClaimDetail } = await import('@interdomestik/domain-claims');
  const { readOpsClaimDetailData } =
    await import('@interdomestik/domain-documents/claim-documents');
  const { getMemberClaimDetail } =
    await import('@/features/claims/tracking/server/getMemberClaimDetail');
  const { getClaimMessages } = await import('@/actions/messaging.core');
  const { getDocumentAccessCore } = await import('@/app/api/documents/_core');

  const signIn = (actor: Actor) => {
    const { id, tenantId, role, branchId } = actor;
    const authority = mintTestTenantAuthority(tenantId, {
      userId: id,
      role,
      branchId,
      purpose: 'session',
    });
    const session = { user: { id, role, branchId, tenantId, accessTenantId: tenantId } };
    signedIn.current = { session, authority };
    return { authority, session };
  };

  /** What the actor gets from every reader that its portal serves; a refusal reads as nothing. */
  return async function read(actor: Actor, key: CaseKey) {
    const ids = f.cases[key];
    const { authority, session } = signIn(actor);
    const { claimId } = ids;
    // The member layout sends every office role to its own portal, so only these two reach it.
    const portal = actor.role === 'member' || actor.role === 'agent';
    const member = portal ? await getMemberClaimDetail(claimId) : null;
    const staff = await getStaffClaimDetail({ authority, claimId });
    const office = await readOpsClaimDetailData({ authority, claimId });
    const documents: string[] = [];
    for (const [name, documentId] of [
      ['legacy', ids.legacyDocument],
      ['shared', ids.sharedDocument],
    ] as const) {
      const access = await getDocumentAccessCore({
        authority,
        session,
        documentId,
        mode: 'download',
        deps: { db, storage: {} as never },
      });
      if (access.ok) documents.push(name);
    }
    const messages = await getClaimMessages(claimId);
    // A failed read or a missing sign-in is not a refusal.
    expect([undefined, 'Access denied', 'Claim not found']).toContain(messages.error);
    const names = new Map([
      [ids.publicMessage, 'public'],
      [ids.internalMessage, 'internal'],
    ]);
    return {
      claim: Boolean(member || staff || office),
      documents,
      messages: (messages.data ?? []).map(message => names.get(message.id) ?? message.id),
      usage: (member?.matterAllowance ?? staff?.matterAllowance)?.consumedCount ?? null,
    };
  };
}

describe.skipIf(!enabled)('pilot role matrix under the restricted role', () => {
  let read: Awaited<ReturnType<typeof openReaders>>;
  let database: typeof import('@interdomestik/database');

  beforeAll(async () => {
    const adminUrl = process.env.E2E_DATABASE_URL!;
    expect(new URL(adminUrl).hostname).toBe('127.0.0.1');
    expect(new URL(process.env.DATABASE_URL_RLS!).username).not.toBe(new URL(adminUrl).username);
    vi.stubEnv('DATABASE_URL', adminUrl);
    const { assertRlsConnectionRoleReady } = await import('@interdomestik/database/db');
    await assertRlsConnectionRoleReady();
    database = await import('@interdomestik/database');
    await seedPilotRoles(database.dbAdmin, database, f);
    read = await openReaders();
  }, 120_000);

  afterAll(async () => {
    if (database) await removePilotRoles(database.dbAdmin, database, f);
    vi.unstubAllEnvs();
  });

  describe.each(['submitted', 'draft', 'foreign'] as const)('%s case', key => {
    it.each(Object.keys(f.actors) as ActorKey[])('%s', async name => {
      const expected = { ...(EXPECTED[key][name] ?? nothing) };
      expect(await read(f.actors[name], key)).toMatchObject(expected);
    });
  });

  it("shows a company's contact no roster, and no case content in the company's own list", async () => {
    const { mintTestTenantAuthority } =
      await import('@interdomestik/database/testing/tenant-authority');
    const { listSponsorsForActor, readSponsorRoster } =
      await import('@interdomestik/domain-membership-billing/sponsors/roster-view');
    const { termId, sponsorId } = f.sponsor;
    const view = async (actor: Actor, agentTier: string | null) => {
      const authority = mintTestTenantAuthority(actor.tenantId, {
        userId: actor.id,
        role: actor.role,
        branchId: actor.branchId,
      });
      const reader = {
        userId: actor.id,
        role: actor.role,
        branchId: actor.branchId,
        agentTier,
      };
      return {
        companies: await listSponsorsForActor(authority, reader),
        roster: await readSponsorRoster(
          authority,
          reader,
          { hasCredential: () => Promise.resolve(true) },
          { termId, now: new Date() }
        ),
      };
    };

    // The billing contact has no office role: the address on the agreement grants nothing.
    expect(await view(f.actors.companyContact, null)).toEqual({
      companies: [],
      roster: { ok: false, error: 'forbidden' },
    });

    // The list that an office agent hands to the company names the employee and nothing of a case.
    const list = await view(f.actors.agent, 'office');
    expect(list.companies.map(company => company.sponsorId)).toEqual([sponsorId]);
    expect(list.roster).toMatchObject({
      ok: true,
      value: { entries: [{ entryId: f.sponsor.entryId, firstName: 'Test', lastName: 'Employee' }] },
    });
    if (!list.roster.ok) return;
    expect(Object.keys(list.roster.value.entries[0]!).sort()).toEqual(
      ['email', 'entryId', 'firstName', 'lastName', 'leftCompany', 'status'].sort()
    );
    const text = JSON.stringify(list);
    for (const secret of [CASE_MARKER, f.cases.submitted.claimId, f.cases.draft.claimId, f.usageId])
      expect(text).not.toContain(secret);
  });
});
