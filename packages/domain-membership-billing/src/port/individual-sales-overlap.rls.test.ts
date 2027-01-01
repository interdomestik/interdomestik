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
import { registerRaceCases } from '../test/__tests__/individual-sales/individual-sale-races.test-support';
import { registerLeadApprovalRaceCases } from '../test/__tests__/individual-sales/lead-approval-races.test-support';
import { registerRateAgeRaceCases } from '../test/__tests__/individual-sales/rate-age-races.test-support';
import { registerVerificationConcurrencyCases } from '../test/__tests__/individual-sales/rate-verification-concurrency.test-support';
import {
  grantSaleFixturePrerequisites,
  saleFixture,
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
  }
);
