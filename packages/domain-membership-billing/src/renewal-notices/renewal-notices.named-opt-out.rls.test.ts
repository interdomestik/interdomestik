import { expect, it } from 'vitest';
import { paymentPortTestSession } from '../../../database/test/exchange-rates.fixture';
import {
  insert,
  row,
  seedSponsorScope,
  uid,
} from '../../../database/test/sponsor-seed.test-support';
import { optOutTokenHash } from '../sponsors/roster-crypto';
import {
  readStoredRosterRecipient,
  seedFailedCompany,
} from './__tests__/named-notices.test-support';
import { rlsRun } from './__tests__/renewal-notices.test-support';

it(
  'hides the name and profile after a post-term opt-out or a legacy confirmation',
  rlsRun(async ({ admin }) => {
    const token = uid();
    const legacyToken = uid();
    const scope = await seedSponsorScope(admin, undefined, optOutTokenHash(token));
    const legacy = await seedSponsorScope(admin, undefined, optOutTokenHash(legacyToken));
    await seedFailedCompany(admin, scope);
    await seedFailedCompany(admin, legacy);

    const { optOutByToken } = await import('../sponsors/opt-out');
    const { listNamedRenewalNotices } = await import('./index');
    const authority = paymentPortTestSession(scope.tenant, scope.staff, 'tenant_admin');
    const legacyAuthority = paymentPortTestSession(legacy.tenant, legacy.staff, 'tenant_admin');
    const failed = { kind: 'failed', company: 'Test sponsor' };
    const hidden = { ...failed, person: null, memberUserId: null };
    expect(await listNamedRenewalNotices(authority)).toMatchObject([
      { ...failed, person: 'Test Person', memberUserId: scope.user },
    ]);
    expect(await listNamedRenewalNotices(legacyAuthority)).toMatchObject([
      { ...failed, person: 'Test Person', memberUserId: legacy.user },
    ]);

    const withinThirtyDays = new Date('2041-01-15T00:00:00.000Z');
    expect(await optOutByToken(token, withinThirtyDays)).toEqual({ ok: true, revoked: 0 });
    const stored = await readStoredRosterRecipient(admin, scope);
    expect(stored).toMatchObject({
      first_name: 'Test',
      last_name: 'Person',
      user_id: scope.user,
      revoked_at: null,
      left_company_at: null,
    });
    expect(stored.opted_out_at).toBeTruthy();
    expect(await listNamedRenewalNotices(authority)).toMatchObject([hidden]);

    // Historical evidence: the earlier writer confirmed an opt-out without marking the entry.
    await insert(admin, 'sponsor_mail_outbox', {
      ...row(legacy, 'sponsor_mail_outbox', true),
      kind: 'opt_out_confirmation',
      idempotency_key: `sponsor-entry:${legacy.sponsor_roster_entries}:opt_out_confirmation`,
    });
    expect(await optOutByToken(legacyToken, withinThirtyDays)).toEqual({ ok: false });
    expect(await readStoredRosterRecipient(admin, legacy)).toEqual({
      first_name: 'Test',
      last_name: 'Person',
      user_id: legacy.user,
      revoked_at: null,
      opted_out_at: null,
      left_company_at: null,
    });
    expect(await listNamedRenewalNotices(legacyAuthority)).toMatchObject([hidden]);
  }),
  120_000
);
