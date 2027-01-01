import { expect, it } from 'vitest';
import { paymentPortTestSession } from '../../../database/test/exchange-rates.fixture';
import { MID, seedSponsorScope } from '../../../database/test/sponsor-seed.test-support';
import {
  readStoredRosterRecipient,
  seedFailedCompany,
} from './__tests__/named-notices.test-support';
import { rlsRun } from './__tests__/renewal-notices.test-support';

it(
  'hides the name and profile after the company records departure without revoking the seat',
  rlsRun(async ({ admin }) => {
    const scope = await seedSponsorScope(admin);
    await seedFailedCompany(admin, scope);

    const { markLeftCompany } = await import('../sponsors/mark-left-company');
    const { listNamedRenewalNotices } = await import('./index');
    const role = 'tenant_admin';
    const authority = paymentPortTestSession(scope.tenant, scope.staff, role);
    const failed = { kind: 'failed', company: 'Test sponsor' };
    expect(await listNamedRenewalNotices(authority)).toMatchObject([
      { ...failed, person: 'Test Person', memberUserId: scope.user },
    ]);

    const departure = await markLeftCompany(
      authority,
      { role, userId: scope.staff, branchId: null, agentTier: null },
      { entryId: scope.sponsor_roster_entries, now: new Date(MID) }
    );
    expect(departure).toEqual({ ok: true, value: { marked: true } });
    const stored = await readStoredRosterRecipient(admin, scope);
    expect(stored).toMatchObject({
      first_name: 'Test',
      last_name: 'Person',
      user_id: scope.user,
      opted_out_at: null,
      revoked_at: null,
    });
    expect(stored.left_company_at).toBeTruthy();
    expect(await listNamedRenewalNotices(authority)).toMatchObject([
      { ...failed, person: null, memberUserId: null },
    ]);
  }),
  120_000
);
