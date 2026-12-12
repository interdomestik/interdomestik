import { changePilotSwitch } from '@interdomestik/database/pilot-switch';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

import { restricted } from '../../../../../database/test/exchange-rates.fixture';
import { setSalePilotSwitchFixture } from '../../../../../database/test/exchange-rates-sale.fixture';
import type { SaleInput } from '../../../port/sale-input';
import { holdingSale, race, saleScope } from './individual-sale-offer-races.test-support';
import {
  absent,
  accepted,
  completed,
  refused,
  success,
  type SaleFixture,
} from './individual-sales.test-support';

const closeSales = {
  key: 'new_sales',
  enabled: false,
  expectedRevision: 1,
  reason: 'Synthetic pilot closure',
} as const;

const closedSwitch = { state: 'closed', revision: 2, wellFormed: true };

function changeSwitch(f: SaleFixture) {
  return saleScope(f, f.owner, tx => changePilotSwitch(tx, f.owner.authority, closeSales));
}

const salePaths = [
  {
    entry: 'standalone',
    write: (f: SaleFixture, input: SaleInput, who = f.owner) => f.sale(input, who),
  },
  {
    entry: 'composed',
    async write(f: SaleFixture, input: SaleInput, who = f.owner) {
      const { recordSaleInTx } = await import('../../../payment-port-compose');
      return saleScope(f, who, tx => recordSaleInTx(tx, who.authority, input, who));
    },
  },
] as const;

export function registerSaleClosureCases(fixture: () => Promise<SaleFixture>) {
  it.each(salePaths)(
    '$entry denies closed, missing, and malformed switches even with another tenant open',
    async ({ write }) => {
      const f = await fixture();
      const input = accepted(await f.sellable(), { memberUserId: f.member.id });
      await setSalePilotSwitchFixture(f.admin, f.otherTenantId, { enabled: true, revision: 1 });
      expect(success(await changeSwitch(f)).switch).toStrictEqual(closedSwitch);
      expect(await write(f, input)).toStrictEqual(refused('CLOSED'));
      expect(await f.counts(input.operationKey)).toStrictEqual(absent);

      await f.admin`delete from public.tenant_settings
        where tenant_id = ${f.tenantId} and category = 'pilot' and key = 'new_sales'`;
      expect(await write(f, input)).toStrictEqual(refused('CLOSED'));
      expect(await f.counts(input.operationKey)).toStrictEqual(absent);

      await setSalePilotSwitchFixture(f.admin, f.tenantId, { enabled: 'true', revision: 1 });
      expect(await write(f, input)).toStrictEqual(refused('CLOSED'));
      expect(await f.counts(input.operationKey)).toStrictEqual(absent);
    }
  );

  it.each(salePaths)(
    '$entry preserves scoped replays and visible conflict after closure without creating rows',
    async ({ write }) => {
      const f = await fixture();
      const offer = await f.sellable();
      const input = accepted(offer, { leadId: await f.lead() });
      const original = success(await write(f, input, f.agent));
      expect(await f.counts(input.operationKey)).toStrictEqual(completed);
      expect(success(await changeSwitch(f)).switch).toStrictEqual(closedSwitch);

      expect(await write(f, input, f.agent)).toStrictEqual(original);
      const changed = { ...input, amountMkdMinor: input.amountMkdMinor + 1n };
      expect(await write(f, changed, f.agent)).toStrictEqual(refused('conflict'));
      expect(await write(f, input, f.otherAgent)).toStrictEqual(refused('not_found'));

      const fresh = accepted(offer, { leadId: await f.lead(f.otherAgent.id) });
      const hidden = { ...fresh, operationKey: input.operationKey };
      const freshRefusal = await write(f, fresh, f.otherAgent);
      expect(freshRefusal).toStrictEqual(refused('CLOSED'));
      expect(await write(f, hidden, f.otherAgent)).toStrictEqual(freshRefusal);
      expect(await f.counts(input.operationKey)).toStrictEqual(completed);
      expect(await f.counts(fresh.operationKey)).toStrictEqual(absent);
    }
  );
}
export function registerClosureRaces(fixture: () => Promise<SaleFixture>) {
  it.each(salePaths)(
    '$entry waits for an operator who acquired the switch first and refuses after commit',
    async ({ write }) => {
      const f = await fixture();
      const input = accepted(await f.sellable(), { memberUserId: f.member.id });
      const { second } = await race(
        f,
        hold =>
          saleScope(f, f.owner, async tx => {
            const [{ pid }] = await tx.execute<{ pid: number }>(
              sql`select pg_backend_pid() as pid`
            );
            const { switch: admission } = success(
              await changePilotSwitch(tx, f.owner.authority, closeSales)
            );
            expect(admission).toStrictEqual(closedSwitch);
            await hold(pid);
          }),
        () => write(f, input)
      );
      expect(second).toStrictEqual(refused('CLOSED'));
      expect(await f.counts(input.operationKey)).toStrictEqual(absent);
    },
    15_000
  );

  it('releases the buyer lock after a composed replay conflicts before outer commit', async () => {
    const f = await fixture();
    const leadId = await f.lead();
    const input = accepted(await f.sellable(), { leadId });
    success(await f.sale(input));
    success(await changeSwitch(f));
    const { recordSaleInTx } = await import('../../../payment-port-compose');

    await saleScope(f, f.owner, async tx => {
      const changed = { ...input, amountMkdMinor: input.amountMkdMinor + 1n };
      expect(await recordSaleInTx(tx, f.owner.authority, changed, f.owner)).toStrictEqual(
        refused('conflict')
      );
      const locked = await restricted(
        f.peer,
        f.tenantId,
        peer => peer`select id from member_leads where id = ${leadId} for update nowait`
      );
      expect([...locked]).toStrictEqual([{ id: leadId }]);
    });
    expect(await f.counts(input.operationKey)).toStrictEqual(completed);
  });

  it('keeps the buyer lock until outer commit after a successful composed replay', async () => {
    const f = await fixture();
    const leadId = await f.lead();
    const input = accepted(await f.sellable(), { leadId });
    const original = success(await f.sale(input));
    success(await changeSwitch(f));
    const { recordSaleInTx } = await import('../../../payment-port-compose');

    const { second } = await race(
      f,
      hold =>
        saleScope(f, f.owner, async tx => {
          expect(await recordSaleInTx(tx, f.owner.authority, input, f.owner)).toStrictEqual(
            original
          );
          const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
          await hold(pid);
        }),
      () =>
        restricted(
          f.peer,
          f.tenantId,
          peer => peer`select id from member_leads where id = ${leadId} for update`
        )
    );
    expect([...second]).toStrictEqual([{ id: leadId }]);
    expect(await f.counts(input.operationKey)).toStrictEqual(completed);
  }, 15_000);

  it('waits to close until an admitted composed sale commits and denies the next sale', async () => {
    const f = await fixture();
    const input = accepted(await f.sellable(), { memberUserId: f.member.id });
    const { second } = await race(f, holdingSale(f, input), () => changeSwitch(f));
    expect(success(second).switch).toStrictEqual(closedSwitch);
    expect(await f.counts(input.operationKey)).toStrictEqual(completed);

    const nextBuyer = await f.addUser('member', f.homeBranch);
    const next = { ...input, buyer: { memberUserId: nextBuyer.id }, operationKey: randomUUID() };
    expect(await f.sale(next)).toStrictEqual(refused('CLOSED'));
    expect(await f.counts(next.operationKey)).toStrictEqual(absent);
  }, 15_000);
}
