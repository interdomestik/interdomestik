import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  restricted,
  type PaymentPortTestTransaction as Tx,
} from '../../../../../database/test/exchange-rates.fixture';
import { holdingChange, race } from './individual-sale-offer-races.test-support';
import { cashMarkets, sellUnder, type CashMarket } from './individual-sales.test-support';
import { entries, live, sell, store, voidSale, type Fixture } from './lead-approval.test-support';

export function registerLeadApprovalRaceCases(fixture: Fixture) {
  const pending = async (law: CashMarket) => {
    const f = await fixture();
    await f.sellable();
    await sellUnder(f, law);
    const paid = await sell(f);
    const id = randomUUID();
    await restricted(f.peer, f.tenantId, tx => store(tx, f, id, paid, 'pending'));
    const approve = (tx: Tx) => Promise.resolve(entries.update.approve(tx, f, id, paid));
    const state = async () => {
      const [row] = await f.admin`select a.status, s.voided_at is not null as voided
        from public.lead_payment_attempts a join public.membership_sales s on s.id = a.sale_id
        where a.id = ${id}`;
      return { ...row };
    };
    return { f, paid, approve, state };
  };

  it.each(cashMarkets)(
    'under the law %s refuses an approval that waited for the void of its sale',
    async law => {
      const { f, paid, approve, state } = await pending(law);
      const voidFirst = (hold: (pid: number) => Promise<void>) =>
        f.peer.begin(async tx => {
          const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
          await tx`update public.membership_sales set voided_at = now(), voided_by = ${f.owner.id},
          void_reason = 'Synthetic void' where tenant_id = ${f.tenantId} and id = ${paid.saleId}`;
          await hold(pid);
        });
      await expect(
        race(f, voidFirst, () => restricted(f.peer, f.tenantId, approve))
      ).rejects.toMatchObject({ code: '23514', constraint_name: live });
      expect(await state()).toEqual({ status: 'pending', voided: true });
    }
  );

  it.each(cashMarkets)(
    'under the law %s makes a void wait for the approval that holds the sale',
    async law => {
      const { f, paid, approve, state } = await pending(law);
      await race(f, holdingChange(f, approve), () => voidSale(f, paid.saleId));
      expect(await state()).toEqual({ status: 'succeeded', voided: true });
    }
  );
}
