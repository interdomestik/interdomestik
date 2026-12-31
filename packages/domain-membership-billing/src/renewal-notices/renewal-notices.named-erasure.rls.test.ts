import { expect, it } from 'vitest';
import { paymentPortTestSession } from '../../../database/test/exchange-rates.fixture';
import { erase } from '../../../database/test/privacy-procedure.fixture';
import { createStorage } from '../../../database/test/privacy-rights-persons.fixture';
import { seedSponsorScope } from '../../../database/test/sponsor-seed.test-support';
import { seedFailedMember } from './__tests__/named-notices.test-support';
import { rlsRun, seedMember } from './__tests__/renewal-notices.test-support';

it(
  'keeps the failed notice while hiding the name and profile after the erasure rehearsal',
  rlsRun(async ({ admin }) => {
    await createStorage(admin);
    const scope = await seedSponsorScope(admin);
    const member = 'renewal-erasure-test';
    const subscription = `sub-${member}`;
    const day = '2025-12-31';
    await seedMember(admin, scope.tenant, member, new Date('2026-01-01T00:00:00.000Z'));
    const id = await seedFailedMember(admin, scope.tenant, member, subscription, day);
    await admin`update subscriptions set status = 'canceled' where id = ${subscription}`;

    const { listNamedRenewalNotices } = await import('./index');
    const authority = paymentPortTestSession(scope.tenant, scope.staff, 'tenant_admin');
    const failed = { kind: 'failed', company: null, periodEnd: day, attempts: 1 };
    expect(await listNamedRenewalNotices(authority)).toEqual([
      { ...failed, person: 'Synthetic member', memberUserId: member },
    ]);

    await admin.begin(tx =>
      erase(tx, '', { TENANT_ID: scope.tenant, USER_ID: member, EMAIL: `${member}@example.test` })
    );
    const [stored] = await admin`select n.state, n.member_user_id, u.name
      from membership_renewal_notices n join "user" u
      on (u.tenant_id, u.id) = (n.tenant_id, n.member_user_id)
      where n.tenant_id = ${scope.tenant} and n.id = ${id}`;
    expect(stored).toEqual({ state: 'failed', member_user_id: member, name: '[erased]' });
    expect(await listNamedRenewalNotices(authority)).toEqual([
      { ...failed, person: null, memberUserId: null },
    ]);
  }),
  120_000
);
