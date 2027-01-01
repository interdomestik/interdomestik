import { overlap } from '../../../database/test/pool-proof.fixture';
import {
  paymentPortTestSession,
  runtimeRole,
  signal,
  withPaymentPortDatabase,
  type PaymentPortDatabase,
} from '../../../database/test/exchange-rates.fixture';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { registerAgentChangeOrderCases } from '../test/__tests__/individual-sales/agent-change-order.test-support';
import { registerEntitlementOrderCases } from '../test/__tests__/individual-sales/entitlement-order.test-support';
import {
  registerClosureRaces,
  verifyClosureAfterSale,
} from '../test/__tests__/individual-sales/individual-sale-closure.test-support';
import { registerCoverageRaces } from '../test/__tests__/individual-sales/individual-sale-coverage.test-support';
import { saleScope } from '../test/__tests__/individual-sales/individual-sale-offer-races.test-support';
import { registerRaceCases } from '../test/__tests__/individual-sales/individual-sale-races.test-support';
import { registerLeadApprovalRaceCases } from '../test/__tests__/individual-sales/lead-approval-races.test-support';
import { registerRateAgeRaceCases } from '../test/__tests__/individual-sales/rate-age-races.test-support';
import { registerVerificationConcurrencyCases } from '../test/__tests__/individual-sales/rate-verification-concurrency.test-support';
import {
  accepted,
  grantSaleFixturePrerequisites,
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
      overlap('individual-sales', 2);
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

    registerCoverageRaces(fixture);
    registerEntitlementOrderCases(fixture);
    registerAgentChangeOrderCases(fixture);
    registerClosureRaces(fixture);
    it(
      'waits to close until an admitted composed sale commits and denies the next sale',
      () => verifyClosureAfterSale(fixture),
      15_000
    );
    registerRaceCases(fixture);
    registerLeadApprovalRaceCases(fixture);
    registerVerificationConcurrencyCases(fixture);
    registerRateAgeRaceCases(fixture);

    it('commits composed replays of two leads in opposite orders', async () => {
      const f = await fixture();
      const offer = await f.sellable();
      const a = accepted(offer, { leadId: await f.lead() });
      const b = accepted(offer, { leadId: await f.lead() });
      const saleA = success(await f.sale(a, f.agent)).sale;
      const saleB = success(await f.sale(b, f.agent)).sale;
      const { recordSaleInTx } = await import('../payment-port-compose');
      const arrivedA = signal();
      const arrivedB = signal();
      const continueReplays = signal();
      const replay = (first: typeof a, second: typeof a, arrived: typeof arrivedA) =>
        saleScope(f, f.agent, async tx => {
          const record = (input: typeof a) => recordSaleInTx(tx, f.agent.authority, input, f.agent);
          const firstId = success(await record(first)).sale.id;
          arrived.resolve();
          await continueReplays.promise;
          return [firstId, success(await record(second)).sale.id];
        });
      const left = replay(a, b, arrivedA);
      const right = replay(b, a, arrivedB);
      try {
        await Promise.race([
          Promise.all([arrivedA.promise, arrivedB.promise]),
          Promise.race([left, right]).then(() => {
            throw new Error('A composed replay finished before the other held its first lead');
          }),
        ]);
        continueReplays.resolve();
        await expect(Promise.all([left, right])).resolves.toEqual([
          [saleA.id, saleB.id],
          [saleB.id, saleA.id],
        ]);
      } finally {
        continueReplays.resolve();
        await Promise.allSettled([left, right]);
      }
    }, 15_000);
  }
);
