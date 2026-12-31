import { convertLeadToMember } from '@interdomestik/domain-leads/convert';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { copyIn } from '../../../../../database/test/copy-in';
import {
  restricted,
  runSequentially,
  runtimeRole,
  type PaymentPortTestTransaction as Tx,
} from '../../../../../database/test/exchange-rates.fixture';
import { holdingChange, race } from './individual-sale-offer-races.test-support';
import { accepted, success, type SaleFixture } from './individual-sales.test-support';

type Payment = { leadId: string; saleId: string | null; amount: string; currency: string };
type Fixture = () => Promise<SaleFixture>;

const required = 'lead_payment_attempts_sale_required';
const live = 'lead_payment_attempts_live_sale_required';
const foreignKey = 'lead_payment_attempts_sale_fk';

async function sell(f: SaleFixture, channel: 'cash' | 'bank_transfer' = 'cash'): Promise<Payment> {
  const leadId = await f.lead();
  const input = { ...accepted(await f.offer(), { leadId }), channel };
  const { sale } = success(await f.sale(input, f.agent));
  return { leadId, saleId: sale.id, amount: sale.amountMkdMinor.toString(), currency: 'MKD' };
}

const voidSale = (f: SaleFixture, saleId: string | null) => f.peer`
  update public.membership_sales set voided_at = now(), voided_by = ${f.owner.id},
    void_reason = 'Synthetic void' where tenant_id = ${f.tenantId} and id = ${saleId}`;

function store(tx: Tx, f: SaleFixture, id: string, p: Payment, status: string) {
  return tx`insert into public.lead_payment_attempts
    (id, tenant_id, lead_id, sale_id, method, status, amount, currency, updated_at)
    values (${id}, ${f.tenantId}, ${p.leadId}, ${p.saleId}, 'cash', ${status}, ${p.amount},
      ${p.currency}, now())`;
}

type Approve = (tx: Tx, f: SaleFixture, id: string, payment: Payment) => PromiseLike<unknown>;
/** `proposes` a new approved row; the others start from the stored pending payment. */
const entries: Record<string, { proposes: boolean; stored: boolean; approve: Approve }> = {
  insert: {
    proposes: true,
    stored: false,
    approve: (tx, f, id, p) => store(tx, f, id, p, 'succeeded'),
  },
  update: {
    proposes: false,
    stored: true,
    approve: (tx, f, id) => tx`update public.lead_payment_attempts set status = 'succeeded'
      where tenant_id = ${f.tenantId} and id = ${id}`,
  },
  upsert: {
    proposes: true,
    stored: true,
    approve: (tx, f, id, p) => tx`insert into public.lead_payment_attempts
      (id, tenant_id, lead_id, sale_id, method, status, amount, currency, updated_at)
      values (${id}, ${f.tenantId}, ${p.leadId}, ${p.saleId}, 'cash', 'pending', ${p.amount},
        ${p.currency}, now())
      on conflict (id) do update set status = 'succeeded'`,
  },
  'merge of a stored row': { proposes: false, stored: true, approve: merge },
  'merge of a new row': { proposes: true, stored: false, approve: merge },
  copy: {
    proposes: true,
    stored: false,
    approve: (tx, f, id, p) =>
      copyIn(
        tx,
        `public.lead_payment_attempts
          (id, tenant_id, lead_id, sale_id, method, status, amount, currency, updated_at)`,
        [
          id,
          f.tenantId,
          p.leadId,
          p.saleId ?? '\\N',
          'cash',
          'succeeded',
          p.amount,
          p.currency,
          new Date().toISOString(),
        ]
      ),
  },
};

function merge(tx: Tx, f: SaleFixture, id: string, p: Payment) {
  return tx`merge into public.lead_payment_attempts as attempt
    using (select ${id}::text as id) as incoming
      on attempt.id = incoming.id and attempt.tenant_id = ${f.tenantId}
    when matched then update set status = 'succeeded'
    when not matched then insert
      (id, tenant_id, lead_id, sale_id, method, status, amount, currency, updated_at)
      values (incoming.id, ${f.tenantId}, ${p.leadId}, ${p.saleId}, 'cash', 'succeeded',
        ${p.amount}::int, ${p.currency}, now())`;
}

type Actor = 'runtime' | 'owner' | 'owner without a tenant';

function expected(actor: Actor, entry: string, sale: string) {
  const { proposes, stored } = entries[entry];
  // PostgreSQL refuses COPY FROM under row level security before it reads a row.
  if (actor === 'runtime' && entry === 'copy') return '0A000';
  // A pending payment linked to the sale of another lead or tenant cannot even be stored.
  if (stored && sale.startsWith('other')) return foreignKey;
  if (sale === 'none' && proposes && !stored) return actor === 'runtime' ? required : 'stored';
  if (sale === 'none' && entry === 'upsert' && actor === 'runtime') return required;
  return sale === 'live' && actor !== 'owner without a tenant' ? 'stored' : live;
}

export function registerLeadApprovalCases(fixture: Fixture) {
  it('approves a payment only with its live matching cash sale, by every entry and role', async () => {
    const f = await fixture();
    const foreign = await fixture();
    await f.sellable();
    await foreign.sellable();
    const paid = await sell(f);
    const voided = await sell(f);
    await voidSale(f, voided.saleId);
    const sales: Record<string, Payment> = {
      none: { ...paid, leadId: await f.lead(), saleId: null },
      live: paid,
      voided,
      'other lead': { ...paid, leadId: await f.lead() },
      'other tenant': { ...(await sell(foreign)), leadId: await f.lead() },
      'wrong amount': { ...paid, amount: String(Number(paid.amount) + 100) },
      'wrong currency': { ...paid, currency: 'EUR' },
      'wrong channel': await sell(f, 'bank_transfer'),
    };
    // An owner of the table without BYPASSRLS, as production has it, for this transaction only.
    const owner = `lead_payment_owner_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const undo = new Error('undo');
    const actual: Record<string, string> = {};
    const wanted: Record<string, string> = {};

    const run = f.admin.begin('isolation level read committed', async tx => {
      await tx.unsafe(`create role ${owner} nologin nosuperuser nobypassrls;
        grant usage on schema public to ${owner};
        grant select, update (id) on public.membership_sales to ${owner};
        alter table public.lead_payment_attempts owner to ${owner}`);
      const act = async (cell: Tx, role: string, tenant: string) => {
        await cell.unsafe(`reset role; set local role ${role}`);
        await cell`select set_config('app.current_access_tenant_id', ${tenant}, true),
          set_config('app.current_tenant_id', ${tenant}, true)`;
      };
      const tryCell = async (actor: Actor, entry: string, payment: Payment) => {
        const id = randomUUID();
        try {
          await tx.savepoint(async cell => {
            if (entries[entry].stored) {
              await act(cell, owner, f.tenantId);
              await store(cell, f, id, payment, 'pending');
            }
            await act(
              cell,
              actor === 'runtime' ? runtimeRole : owner,
              actor === 'owner without a tenant' ? '' : f.tenantId
            );
            await entries[entry].approve(cell, f, id, payment);
            await cell.unsafe('reset role');
            expect([
              ...(await cell`select status, sale_id from public.lead_payment_attempts where id = ${id}`),
            ]).toEqual([{ status: 'succeeded', sale_id: payment.saleId }]);
            throw undo;
          });
        } catch (error) {
          if (error === undo) return 'stored';
          const { code, constraint_name } = error as { code?: string; constraint_name?: string };
          if (!code) throw error;
          return constraint_name ?? code;
        }
        throw new Error('A cell must be undone');
      };
      const cells = (['runtime', 'owner', 'owner without a tenant'] as const).flatMap(actor =>
        Object.keys(entries).flatMap(entry =>
          Object.keys(sales).map(sale => ({ actor, entry, sale }))
        )
      );
      await runSequentially(cells, async ({ actor, entry, sale }) => {
        const name = `${actor} | ${entry} | ${sale}`;
        wanted[name] = expected(actor, entry, sale);
        actual[name] = await tryCell(actor, entry, sales[sale]);
      });
      throw undo;
    });
    await expect(run).rejects.toBe(undo);
    expect(actual).toEqual(wanted);
    expect(Object.keys(actual)).toHaveLength(144);
  }, 60_000);

  it('keeps a payment on its sale and its lead', async () => {
    const f = await fixture();
    await f.sellable();
    const paid = await sell(f);
    const other = await sell(f);
    const id = randomUUID();
    await restricted(f.admin, f.tenantId, tx => store(tx, f, id, paid, 'pending'));
    await expect(
      f.admin`update public.lead_payment_attempts set sale_id = ${other.saleId} where id = ${id}`
    ).rejects.toMatchObject({ constraint_name: 'lead_payment_attempts_sale_immutable' });
    await expect(
      f.admin`update public.lead_payment_attempts set lead_id = ${other.leadId} where id = ${id}`
    ).rejects.toMatchObject({ constraint_name: foreignKey });
  });

  it('lets an approval from before the sale link be erased, and never converts it', async () => {
    const f = await fixture();
    const leadId = await f.lead();
    const id = randomUUID();
    await store(
      f.admin as unknown as Tx,
      f,
      id,
      { leadId, saleId: null, amount: '100', currency: 'EUR' },
      'succeeded'
    );
    await f.admin`update public.lead_payment_attempts set verified_by = ${f.staff.id},
      verified_at = now(), verification_note = 'Synthetic note' where id = ${id}`;
    await f.admin`update public.member_leads set status = 'paid' where id = ${leadId}`;
    await expect(
      convertLeadToMember(f.staff.authority, {
        leadId,
        admission: { kind: 'verified_cash', attemptId: id },
      })
    ).rejects.toThrow('Lead payment is not verified');
    await restricted(
      f.admin,
      f.tenantId,
      tx => tx`update public.lead_payment_attempts set verified_by = null, verification_note = null
        where tenant_id = ${f.tenantId} and id = ${id}`
    );
    const [kept] = await f.admin`select status, verified_by, verification_note,
        (select count(*)::int from public.subscriptions where tenant_id = ${f.tenantId}) as subscriptions
      from public.lead_payment_attempts where id = ${id}`;
    expect(kept).toEqual({
      status: 'succeeded',
      verified_by: null,
      verification_note: null,
      subscriptions: 0,
    });
  });
}

export function registerLeadApprovalRaceCases(fixture: Fixture) {
  const pending = async () => {
    const f = await fixture();
    await f.sellable();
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

  it('refuses an approval that waited for the void of its sale', async () => {
    const { f, paid, approve, state } = await pending();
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
  });

  it('makes a void wait for the approval that holds the sale', async () => {
    const { f, paid, approve, state } = await pending();
    await race(f, holdingChange(f, approve), () => voidSale(f, paid.saleId));
    expect(await state()).toEqual({ status: 'succeeded', voided: true });
  });
}
