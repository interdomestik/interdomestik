import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  leaseOf,
  notices,
  seedMember,
  tenantA,
  tenantB,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

it(
  'a valid lease token finishes nothing under another tenant scope, and finishes under its own',
  rlsRun(async ({ admin }) => {
    await seedMember(admin, tenantA, 'owner', new Date(Date.now() + DAY));
    await seedMember(admin, tenantB, 'other', new Date(Date.now() + DAY));
    const { withTenantAuthority } =
      await import('@interdomestik/database/tenant-authority-context');
    const { sql } = await import('@interdomestik/database');
    const a = paymentPortTestScheduledAuthority(tenantA);
    const b = paymentPortTestScheduledAuthority(tenantB);
    const run = (authority: typeof a, statement: string) =>
      withTenantAuthority(authority, tx => tx.execute(sql.raw(statement))) as Promise<unknown[]>;
    await run(
      a,
      `insert into membership_renewal_notices
      (id, tenant_id, member_user_id, subscription_id, period_end)
      values ('n', '${tenantA}', 'owner', 'sub-owner', '2027-01-01')`
    );
    const [{ id }] = await notices(admin);
    const token = crypto.randomUUID();
    await run(
      a,
      `update membership_renewal_notices set state = 'claimed', attempts = 1,
      lease_token = '${token}', lease_until = now() + interval '10 minutes' where id = '${id}'`
    );
    await run(
      a,
      `update membership_renewal_notices set authorized_at = now(),
      transport_deadline = now() + interval '1 minute', finish_lease = '${token}'
      where id = '${id}'`
    );
    const finish = `update membership_renewal_notices set state = 'sent', lease_token = null,
    lease_until = null, authorized_at = null, transport_deadline = null,
    last_error_code = null, finish_lease = '${token}' where id = '${id}' returning id`;

    // The right token under the wrong tenant scope: the row is out of reach, nothing changes.
    expect(await run(b, finish)).toHaveLength(0);
    expect(await notices(admin)).toEqual([
      expect.objectContaining({ id, state: 'claimed', attempts: 1 }),
    ]);
    expect(await leaseOf(admin, id)).toBe(token);

    // Positive control: the same statement under the owning tenant finishes it.
    expect(await run(a, finish)).toHaveLength(1);
    expect(await notices(admin)).toEqual([expect.objectContaining({ id, state: 'sent' })]);
  }),
  120_000
);
