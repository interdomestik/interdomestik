// @vitest-environment node

import {
  addCase,
  addUser,
  KS,
  MK,
  sessionOf,
  withTriggerDatabase,
  type Admin,
} from '@/lib/pilot-triggers/__tests__/seed.test-support';
import { expect, it, vi } from 'vitest';

const { authorize } = vi.hoisted(() => ({ authorize: vi.fn() }));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: authorize }));
vi.mock('@interdomestik/domain-privacy/acceptance', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-privacy/acceptance')>()),
  readOwnAcceptanceState: () => Promise.resolve({ accepted: true }),
}));
vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
  setTag: vi.fn(),
  withServerActionInstrumentation: (_name: string, _options: unknown, run: () => unknown) => run(),
}));

const members = [
  { id: 'list-member', tenantId: KS, caseId: 'list-own', staffId: 'list-staff-ks', day: 3 },
  {
    id: 'list-neighbor',
    tenantId: KS,
    caseId: 'list-neighbor-case',
    staffId: 'list-staff-ks',
    day: 2,
  },
  {
    id: 'list-foreign',
    tenantId: MK,
    caseId: 'list-foreign-case',
    staffId: 'list-staff-mk',
    day: 1,
  },
] as const;

async function seedCases(admin: Admin) {
  await addUser(admin, 'list-staff-ks', KS, 'staff');
  await addUser(admin, 'list-staff-mk', MK, 'staff');
  for (const { id, tenantId, caseId, staffId, day } of members) {
    await addUser(admin, id, tenantId, 'member');
    await addCase(admin, { id: caseId, tenantId, memberId: id, staffId });
    await admin`insert into claim_information_requests
      (tenant_id, claim_id, correlation_id, requested_information, explanation_for_member,
       due_at, responsible_staff_id, created_by_staff_id, sla_posture)
      values (${tenantId}, ${caseId}, gen_random_uuid(), ${caseId}, 'Synthetic explanation',
        make_timestamptz(2026, 12, ${day}, 0, 0, 0, 'UTC'), ${staffId}, ${staffId}, 'incomplete')`;
  }
}

it(
  'lists only the admitted member’s cases and waiting requests after switching accounts',
  // The ordinary web suite has no disposable PostgreSQL server or runtime login.
  { skip: process.env.REQUIRE_RLS_INTEGRATION !== '1', timeout: 120_000 },
  () =>
    withTriggerDatabase(async admin => {
      await seedCases(admin);
      const { assertRlsConnectionRoleReady } = await import('@interdomestik/database/db');
      await assertRlsConnectionRoleReady();
      const { requireMemberAcceptancePage, withRequestAdmission } =
        await import('@/lib/privacy/require-member-acceptance');
      const { getMemberCases } = await import('./member-list');

      for (const { id, tenantId, caseId } of members) {
        authorize.mockClear().mockResolvedValue({
          session: { user: { id, tenantId, role: 'member' } },
          authority: sessionOf(id, tenantId, 'member'),
        });
        const result = await withRequestAdmission(new Headers(), async () => {
          expect(await requireMemberAcceptancePage()).toMatchObject({ ok: true });
          return getMemberCases({ page: 1, perPage: 10 });
        });
        expect(authorize).toHaveBeenCalledTimes(1);
        expect(result.rows.map(row => [row.id, row.requestedInformation])).toEqual([
          [caseId, caseId],
        ]);
        expect(result.memberCounts).toEqual({ all: 1, 'your-turn': 1, office: 0, closed: 0 });
        expect(result.nextRequest).toMatchObject({ claimId: caseId, requestedInformation: caseId });
      }
    })
);
