import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerStaffQueueDraftProof } from './pilot-queue-drafts.proof';
import {
  CASE_MARKER,
  describePilotRoles,
  type Actor,
  type CaseKey,
  type PilotRoles,
} from './pilot-role-matrix.fixture';

import { removePilotRoles, seedPilotRoles } from './pilot-role-matrix-seed.fixture';

// Supply the signed-in actor and use the production readers with the restricted database role.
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
type Reads = {
  /** The case details that open the case. */
  claim: ('memberPage' | 'staffPage' | 'officePage')[];
  /** The documents that open. */
  documents: string[];
  /** The documents that the case details name themselves, apart from the download. */
  listed: string[];
  /** Only a number of documents, as the office detail shows it to a branch manager. */
  counted: number | null;
  messages: string[];
  usage: number | null;
};
const nothing: Reads = {
  claim: [],
  documents: [],
  listed: [],
  counted: null,
  messages: [],
  usage: null,
};
const owner: Reads = {
  ...nothing,
  claim: ['memberPage'],
  documents: BOTH,
  listed: ['legacy'],
  messages: ['public'],
};
const caseStaff: Reads = {
  ...nothing,
  claim: ['staffPage'],
  documents: BOTH,
  messages: ['public', 'internal'],
};
// Answer 27 c: a branch manager reads the case facts of the own branch, never its content.
const manager: Reads = { ...nothing, claim: ['staffPage', 'officePage'], counted: 1 };
// No office administration screen shows the allowance.
const admin: Reads = { ...caseStaff, claim: ['officePage'], listed: ['legacy'] };
type ActorKey = keyof PilotRoles['actors'];

const EXPECTED: Record<CaseKey, Partial<Record<ActorKey, Partial<Reads>>>> = {
  submitted: {
    employee: { ...owner, usage: 1 },
    staff: { ...caseStaff, usage: 1 },
    branchManager: { ...manager, usage: 1 },
    admin,
  },
  draft: {
    employee: { ...owner, usage: 1 },
    // Whether a branch manager sees the facts of a draft is not decided (answer 27 b names staff),
    // so only the content rule is held here. The decided line for staff is the default: nothing.
    branchManager: { documents: [], listed: [], messages: [], usage: null },
    admin,
  },
  // The company's contact and the office of the other branch read this one.
  neighbour: {
    companyContact: owner,
    staffOtherBranch: caseStaff,
    branchManagerOther: manager,
    admin,
  },
  // The same roles in the other tenant read their own case; the home roles read nothing of it.
  foreign: {
    foreignMember: owner,
    foreignStaff: caseStaff,
    foreignManager: manager,
    foreignAdmin: admin,
  },
};

/** The exact refusal of each reader. An outage or a missing sign-in is no refusal of the rule. */
function refusalOf(f: PilotRoles, { role, tenantId }: Actor, key: CaseKey) {
  // These two roles are refused before the case is looked up.
  if (role === 'agent') return { document: 'NOT_FOUND', messages: 'Access denied' };
  if (role === 'branch_manager') return { document: 'FORBIDDEN', messages: 'Access denied' };
  // Another tenant does not even learn that the case exists.
  if (tenantId !== (key === 'foreign' ? f.foreign : f.home))
    return { document: 'NOT_FOUND', messages: 'Claim not found' };
  return { document: 'FORBIDDEN', messages: 'Access denied' };
}

async function openReaders(f: PilotRoles) {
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
  async function read(actor: Actor, key: CaseKey) {
    const ids = f.cases[key];
    const { authority, session } = signIn(actor);
    const { claimId } = ids;
    // The member layout sends every office role to its own portal, so only these two reach it.
    const portal = actor.role === 'member' || actor.role === 'agent';
    const member = portal ? await getMemberClaimDetail(claimId) : null;
    const staff = await getStaffClaimDetail({ authority, claimId });
    const office = await readOpsClaimDetailData({ authority, claimId });
    const documents: string[] = [];
    const refusedDocuments: string[] = [];
    // One client pair: the second look starts when the first has ended.
    const look = async (name: 'legacy' | 'shared', documentId: string) => {
      const access = await getDocumentAccessCore({
        authority,
        session,
        documentId,
        mode: 'download',
        deps: { db, storage: {} as never },
      });
      if (access.ok) documents.push(name);
      else refusedDocuments.push(access.code);
    };
    await look('legacy', ids.legacyDocument);
    await look('shared', ids.sharedDocument);
    const messages = await getClaimMessages(claimId);
    const names = new Map([
      [ids.publicMessage, 'public'],
      [ids.internalMessage, 'internal'],
      [ids.legacyDocument, 'legacy'],
      [ids.sharedDocument, 'shared'],
    ]);
    const nameOf = ({ id }: { id: string }) => names.get(id) ?? id;
    const files = office?.documents;
    const opened = { memberPage: member, staffPage: staff, officePage: office };
    return {
      claim: (['memberPage', 'staffPage', 'officePage'] as const).filter(detail => opened[detail]),
      documents,
      listed: [...(member?.documents ?? []), ...(files?.kind === 'page' ? files.items : [])].map(
        nameOf
      ),
      counted: files?.kind === 'summary' ? files.count : null,
      messages: (messages.data ?? []).map(nameOf),
      usage: (member?.matterAllowance ?? staff?.matterAllowance)?.consumedCount ?? null,
      refused: { documents: refusedDocuments, messages: messages.error ?? null },
    };
  }

  return { read, signIn };
}

export function registerPilotRoleMatrix(market: 'ks' | 'mk') {
  const f = describePilotRoles(`wp16-${process.env.S8_STAFF_DETAIL_RUN_TOKEN ?? 'unset'}`, market);
  let readers: Awaited<ReturnType<typeof openReaders>>;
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
    readers = await openReaders(f);
  }, 120_000);

  afterAll(async () => {
    if (database) await removePilotRoles(database.dbAdmin, database, f);
    vi.unstubAllEnvs();
  });

  describe.each(['submitted', 'draft', 'neighbour', 'foreign'] as const)('%s case', key => {
    it.each(Object.keys(f.actors) as ActorKey[])('%s', async name => {
      const expected = EXPECTED[key][name] ?? nothing;
      const refusal = refusalOf(f, f.actors[name], key);
      expect(await readers.read(f.actors[name], key)).toMatchObject({
        ...expected,
        refused: {
          documents: expected.documents?.length ? [] : [refusal.document, refusal.document],
          messages: expected.messages?.length ? null : refusal.messages,
        },
      });
    });
  });

  registerStaffQueueDraftProof(f, () => ({ readers, database }));

  /** A company's contact sees no roster, and the company's own list holds no case content. */
  const proveCompanyView = async () => {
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
    expect(new Set(Object.keys(list.roster.value.entries[0]!))).toEqual(
      new Set(['email', 'entryId', 'firstName', 'lastName', 'leftCompany', 'status'])
    );
    const text = JSON.stringify(list);
    for (const secret of [CASE_MARKER, f.cases.submitted.claimId, f.cases.draft.claimId, f.usageId])
      expect(text).not.toContain(secret);
  };
  return { proveCompanyView };
}
