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
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  registerClosureRaces,
  verifyClosureAfterSale,
} from '../test/__tests__/individual-sales/individual-sale-closure.test-support';
import { registerCoverageRaces } from '../test/__tests__/individual-sales/individual-sale-coverage.test-support';
import { race } from '../test/__tests__/individual-sales/individual-sale-offer-races.test-support';
import { registerRaceCases } from '../test/__tests__/individual-sales/individual-sale-races.test-support';
import { registerRateAgeRaceCases } from '../test/__tests__/individual-sales/rate-age-races.test-support';
import { registerVerificationConcurrencyCases } from '../test/__tests__/individual-sales/rate-verification-concurrency.test-support';
import {
  accepted,
  completed,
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
    registerClosureRaces(fixture);
    it(
      'waits to close until an admitted composed sale commits and denies the next sale',
      () => verifyClosureAfterSale(fixture),
      15_000
    );
    it('replays one committed office cash receipt after waiting on the same sale claim', async () => {
      const f = await fixture();
      const input = {
        sale: accepted(await f.sellable(), { memberUserId: f.member.id }),
        fiscalSeries: 'SK-01',
        fiscalNumber: '001',
      };
      const { collectOfficeCash } = await import('./office-cash-collection');
      const claims = await import('./sale-claim');
      const claimSale = claims.claimSale;
      const collect = () => collectOfficeCash(f.staff.authority, input);

      const { first, second } = await race(
        f,
        async hold => {
          let claimingPid: number | undefined;
          let replayingPid: number | undefined;
          const spy = vi.spyOn(claims, 'claimSale').mockImplementation(async (...args) => {
            const [tx, , operationKey] = args;
            expect(operationKey).toBe(input.sale.operationKey);
            const [{ pid, role }] = await tx.execute<{ pid: number; role: string }>(
              sql`select pg_backend_pid() as pid, current_user as role`
            );
            expect(role).toBe(runtimeRole);
            if (claimingPid !== undefined) {
              replayingPid = pid;
              const claim = await claimSale(...args);
              expect(claim).toBeUndefined();
              return claim;
            }

            claimingPid = pid;
            const claim = await claimSale(...args);
            expect(claim).toBeDefined();
            // The helper releases us only after PostgreSQL observes a waiter. The claim
            // stays uncommitted while we confirm the second backend is waiting on its insert.
            await hold(pid);
            if (replayingPid === undefined || replayingPid === pid) {
              throw new Error('Expected a distinct runtime backend for the replay');
            }
            const [waiter] = await f.admin`
              select ${pid}::int = any(pg_blocking_pids(activity.pid)) as blocked,
                activity.query ilike '%insert into%membership_sale_claims%' as claiming
              from pg_stat_activity as activity
              where activity.pid = ${replayingPid} and activity.datname = current_database()
            `;
            expect(waiter).toEqual({ blocked: true, claiming: true });
            return claim;
          });
          try {
            return await collect();
          } finally {
            spy.mockRestore();
          }
        },
        collect
      );

      const { receipt } = success(first);
      expect(success(second).receipt).toEqual(receipt);
      expect(await f.counts(input.sale.operationKey)).toEqual(completed);
      const payments = await f.admin`
          select id, sale_id, office_id, fiscal_series, fiscal_number, document_series,
            document_number, amount_mkd_minor::text as amount_mkd_minor
          from public.membership_payments where tenant_id = ${f.tenantId}
        `;
      expect([...payments]).toEqual([
        {
          id: receipt.id,
          sale_id: receipt.saleId,
          office_id: f.homeBranch,
          fiscal_series: input.fiscalSeries,
          fiscal_number: input.fiscalNumber,
          document_series: receipt.documentSeries,
          document_number: receipt.documentNumber,
          amount_mkd_minor: input.sale.amountMkdMinor.toString(),
        },
      ]);
      const audit = await f.admin`
          select action, actor_id, entity_id from public.audit_log
          where tenant_id = ${f.tenantId} and entity_type = 'membership_payment'
        `;
      expect([...audit]).toEqual([
        {
          action: 'membership.cash_collected',
          actor_id: f.staff.id,
          entity_id: receipt.id,
        },
      ]);
      const [periods] = await f.admin`
          select count(*)::int as memberships
          from public.membership_periods where tenant_id = ${f.tenantId}
        `;
      expect(periods.memberships).toBe(0);
    }, 15_000);
    registerRaceCases(fixture);
    registerVerificationConcurrencyCases(fixture);
    registerRateAgeRaceCases(fixture);
  }
);
