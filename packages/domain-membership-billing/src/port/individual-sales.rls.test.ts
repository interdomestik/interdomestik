import {
  paymentPortTestSession,
  restricted,
  runSequentially,
  runtimeRole,
  signal,
  withPaymentPortDatabase,
  type PaymentPortDatabase,
} from '../../../database/test/exchange-rates.fixture';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { registerEntitlementLockCases } from '../test/__tests__/individual-sales/entitlement-lock.test-support';
import { registerClaimErrorCases } from '../test/individual-sales/individual-sale-claim-errors.test-support';
import { registerSaleClosureCases } from '../test/__tests__/individual-sales/individual-sale-closure.test-support';
import { registerCoverageCases } from '../test/__tests__/individual-sales/individual-sale-coverage.test-support';
import {
  directSaleRow,
  insertDirectSale,
} from '../test/__tests__/individual-sales/individual-sale-direct.test-support';
import { registerInvariantCases } from '../test/__tests__/individual-sales/individual-sale-invariants.test-support';
import { registerOfferCases } from '../test/__tests__/individual-sales/individual-sale-offers.test-support';
import { registerScopeCases } from '../test/__tests__/individual-sales/individual-sale-scope.test-support';
import { registerOfficeBankCases } from '../test/__tests__/individual-sales/office-bank.test-support';
import { registerRateAgeCases } from '../test/__tests__/individual-sales/rate-age.fixture';
import { registerOfficeCashCases } from '../test/__tests__/individual-sales/office-cash.test-support';
import { registerLeadApprovalCases } from '../test/__tests__/individual-sales/lead-approval.test-support';
import { registerLeadCashFulfillmentCases } from '../test/__tests__/individual-sales/lead-cash-fulfillment.test-support';
import { registerLimitReleaseCases } from '../test/__tests__/individual-sales/rate-limit-release.test-support';
import {
  registerLeadPaymentCases,
  registerSaleOfferListCases,
} from '../test/__tests__/individual-sales/lead-payment.test-support';
import { registerVerificationCases } from '../test/__tests__/individual-sales/rate-verification.test-support';
import {
  absent,
  accepted,
  grantSaleFixturePrerequisites,
  refused,
  saleFixture,
  success,
} from '../test/__tests__/individual-sales/individual-sales.test-support';

describe.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'individual sales with the restricted database role',
  () => {
    let database: PaymentPortDatabase;
    let running: Promise<void> | undefined;
    const release = signal();

    beforeAll(async () => {
      const ready = signal();
      running = withPaymentPortDatabase(async db => {
        await grantSaleFixturePrerequisites(db);
        database = db;
        ready.resolve();
        await release.promise;
      });
      await Promise.race([ready.promise, running]);

      const [{ name, version }] = await database.admin<{ name: string; version: string }[]>`
        select current_database() as name, current_setting('server_version_num') as version`;
      expect(name).toMatch(/^wp07_payment_/u);
      expect(Number(version)).toBe(170012);
      const { withTenantAuthority } =
        await import('@interdomestik/database/tenant-authority-context');
      const authority = paymentPortTestSession(randomUUID(), randomUUID(), 'tenant_admin');
      await withTenantAuthority(authority, async tx => {
        const [connection] = await tx.execute<{ name: string; role: string }>(
          sql`select current_database() as name, current_user as role`
        );
        expect(connection).toEqual({ name, role: runtimeRole });
      });
    }, 60_000);

    afterAll(async () => {
      release.resolve();
      await running;
    });

    const fixture = (maxAgeSeconds?: number | null) => saleFixture(database, maxAgeSeconds);
    registerOfficeCashCases(fixture);
    registerOfficeBankCases(fixture);
    registerSaleOfferListCases(fixture);
    registerLeadPaymentCases(fixture);
    registerLeadCashFulfillmentCases(fixture);
    registerLeadApprovalCases(fixture);

    it('requires one immutable sale link in the same tenant and lead for each new attempt', async () => {
      const f = await fixture();
      const leadId = await f.lead();
      const otherLeadId = await f.lead();
      const { sale } = success(await f.sale(accepted(await f.sellable(), { leadId }), f.agent));
      expect(
        await restricted(
          database.admin,
          f.tenantId,
          tx => tx`
        select has_function_privilege(current_user,
          'public.lead_payment_attempt_sale_link_guard()', 'EXECUTE') as allowed
      `
        )
      ).toEqual([{ allowed: false }]);
      const insertAttempt = (tenant: string, lead: string, saleId: string | null) =>
        restricted(
          database.admin,
          tenant,
          tx => tx<{ id: string }[]>`
          insert into public.lead_payment_attempts
            (id, tenant_id, lead_id, sale_id, method, status, amount, currency, updated_at)
          values (${randomUUID()}, ${tenant}, ${lead}, ${saleId}, 'cash', 'pending', 100, 'EUR', now())
          returning id`
        );

      await expect(insertAttempt(f.tenantId, leadId, null)).rejects.toMatchObject({
        code: '23514',
        constraint_name: 'lead_payment_attempts_sale_required',
      });
      await expect(insertAttempt(f.tenantId, otherLeadId, sale.id)).rejects.toMatchObject({
        code: '23503',
        constraint_name: 'lead_payment_attempts_sale_fk',
      });
      await expect(insertAttempt(f.otherTenantId, leadId, sale.id)).rejects.toMatchObject({
        code: '23503',
        constraint_name: 'lead_payment_attempts_sale_fk',
      });

      const [{ id }] = await insertAttempt(f.tenantId, leadId, sale.id);
      await expect(insertAttempt(f.tenantId, leadId, sale.id)).rejects.toMatchObject({
        code: '23505',
        constraint_name: 'lead_payment_attempts_tenant_sale_uq',
      });
      await expect(database.admin`
        update public.lead_payment_attempts set sale_id = null where tenant_id = ${f.tenantId} and id = ${id}
      `).rejects.toMatchObject({
        code: '23514',
        constraint_name: 'lead_payment_attempts_sale_immutable',
      });
      expect(
        await restricted(
          database.admin,
          f.tenantId,
          tx => tx`
        update public.lead_payment_attempts set verification_note = 'synthetic note'
        where tenant_id = ${f.tenantId} and id = ${id} returning sale_id
      `
        )
      ).toEqual([{ sale_id: sale.id }]);
    });

    it('publishes only eligible catalogue values and keeps the exact stored price per plan', async () => {
      const f = await fixture();
      await runSequentially(
        [
          { tier: 'family' },
          { interval: 'month' },
          { currency: 'MKD' },
          { price: '0.00' },
          { price: '-0.01' },
          { active: false },
        ],
        async fields => {
          const planId = await f.plan(fields);
          expect(await f.publish({ planId, legalEntityId: f.legalEntityId })).toEqual(
            refused('invalid')
          );
        }
      );
      const prices = ['1.07', '999999.99'] as const;
      await runSequentially([...prices.entries()], async ([index, price]) => {
        const planId = await f.plan({ price });
        const { version } = success(await f.publish({ planId, legalEntityId: f.legalEntityId }));
        expect(version.listPriceMinor).toBe([107n, 99999999n][index]);
        expect(version.publishedBy).toBe(f.owner.id);
        expect(version.version).toBe(1);
      });

      const business = await f.plan({ tier: 'business', price: '90.00' });
      const { version } = success(
        await f.publish({ planId: business, legalEntityId: f.legalEntityId })
      );
      expect(version.tier).toBe('business');
      expect(await f.quote(business)).toEqual(refused('stale_offer'));
      const offer = await f.sellable();
      const input = {
        ...accepted(offer, { memberUserId: f.member.id }),
        planVersionId: version.id,
      };
      expect(await f.sale(input)).toEqual(refused('stale_offer'));
      const row = await directSaleRow(f, input);
      await expect(
        restricted(f.admin, f.tenantId, tx => insertDirectSale(tx, row))
      ).rejects.toMatchObject({ code: '23514', constraint_name: 'membership_sales_stale_offer' });
      expect(await f.counts(input.operationKey)).toEqual(absent);
    });

    registerOfferCases(fixture);
    registerClaimErrorCases(fixture);
    registerSaleClosureCases(fixture);
    registerInvariantCases(fixture);
    registerScopeCases(fixture);
    registerCoverageCases(fixture);
    registerEntitlementLockCases(fixture);
    registerVerificationCases(fixture);
    registerRateAgeCases(fixture);
    registerLimitReleaseCases(fixture);
  }
);
