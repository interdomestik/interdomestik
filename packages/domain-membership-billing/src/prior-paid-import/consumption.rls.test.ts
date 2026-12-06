import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';
import type { CommandFixture } from './__tests__/commands.fixture';
import {
  decide,
  seedAddressMapping,
  withDecisionLocks,
  withDecisionOperator,
} from './__tests__/decision-operators.fixture';
import {
  bindConsumption,
  prepareConsumption,
  readConsumption,
  twoRowConsumptionSource,
  withConsumptionReader,
} from './__tests__/consumption.test-support';
import {
  orderedConsumption,
  admitted,
  withdraw,
  revoke,
  type Action,
} from './__tests__/consumption-order.test-support';
import { installFinanceWithdrawal } from './__tests__/finance-withdrawal.test-support';
import { installInvalidationCommands } from './__tests__/invalidation-commands.test-support';

usePriorPaidCommandTemplate();

const integration = it.runIf(process.env.BILLING_RLS_INTEGRATION === '1');
const races = [
  { writer: 'root', readerFirst: false },
  { writer: 'root', readerFirst: true },
  { writer: 'finance', readerFirst: false },
  { writer: 'finance', readerFirst: true },
] as const;

integration.for(races)(
  'B2a consumption serializes $writer invalidation, reader first=$readerFirst',
  { timeout: 30000 },
  async ({ writer, readerFirst }, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        const version = await admitted(f, o);
        await installInvalidationCommands(f.db, f.owner);
        await installFinanceWithdrawal(f.db, f.owner);
        await f.db`grant execute on function b2a.revoke_list(text,text,text,text,text,text,text) to ${f.db(o.login)}`;
        await f.db`grant execute on function b2a.withdraw_finance(text,text,text,text,text,text,text) to ${f.db(f.operator)}`;
        await withConsumptionReader(f, async r => {
          const read: Action = {
            client: r.client,
            prepare: async tx => {
              expect(await prepareConsumption(f, r, tx)).toEqual({ ok: true });
            },
            run: tx => readConsumption(f, r, tx),
          };
          const write: Action = {
            client: writer === 'root' ? o.client : f.finance,
            prepare: async tx => {
              const assignment = writer === 'root' ? o.assignment : f.designation;
              const [{ prepared }] =
                await tx`select b2a.prepare(${tx.array([assignment])}::text[],${tx.array([f.list])}::text[],'{}'::text[]) as prepared`;
              expect(prepared).toEqual({ ok: true });
            },
            run: tx => (writer === 'root' ? revoke(f, o, tx) : withdraw(f, tx, version)),
          };
          const results = readerFirst
            ? await orderedConsumption(f, read, write, true)
            : await orderedConsumption(f, write, read, false);
          expect(results[readerFirst ? 1 : 0]).toMatchObject({ ok: true, status: 'revoked' });
          expect(results[readerFirst ? 0 : 1]).toEqual({ ok: true, eligible: readerFirst });
          const after = await r.client.begin(async tx => {
            expect(await prepareConsumption(f, r, tx)).toEqual({ ok: true });
            return readConsumption(f, r, tx);
          });
          expect(after).toEqual({ ok: true, eligible: false });
          expect(
            await f.db`select command from b2a.receipts where command=${writer === 'root' ? 'revoke_list' : 'withdraw_finance'}`
          ).toHaveLength(1);
        });
      })
    );
  }
);

integration(
  'B2a consumption rejects swapped bindings, missing periods and unleased locks',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        await admitted(f, o);
        await withConsumptionReader(f, async r => {
          expect(await r.client.begin(tx => readConsumption(f, r, tx))).toEqual({
            ok: false,
            code: 'forbidden',
          });
          await expect(r.client`select * from b2a.row_versions`).rejects.toThrow();
          await expect(r.client`select * from b2a.consumption_bindings`).rejects.toThrow();
          await expect(
            r.client`select b2a.prepare_protocol('{}','{}','{}',true)`
          ).rejects.toThrow();
          const preparedRead = (period = r.period, root = f.list) =>
            r.client.begin(async tx => {
              expect(await prepareConsumption(f, r, tx, period, root)).toEqual({ ok: true });
              return readConsumption(f, r, tx);
            });
          expect(await preparedRead()).toEqual({ ok: true, eligible: true });
          expect(await preparedRead(randomUUID())).toEqual({ ok: false, code: 'forbidden' });
          expect(await preparedRead(r.period, randomUUID())).toEqual({
            ok: false,
            code: 'forbidden',
          });
          const badBinding = randomUUID();
          await f.db`insert into b2a.consumption_bindings values (${badBinding},${f.tenant},${f.list},${randomUUID()},${r.actor})`;
          expect(
            await r.client.begin(async tx => {
              expect(await prepareConsumption(f, r, tx, badBinding)).toEqual({ ok: true });
              return readConsumption(f, r, tx, badBinding);
            })
          ).toEqual({ ok: true, eligible: false });
          const periodKey = JSON.stringify(['wp07:eligibility:period', f.tenant, r.period]);
          expect(
            await r.client.begin(async tx => {
              await tx`select pg_advisory_xact_lock_shared(hashtextextended(${periodKey},0))`;
              return prepareConsumption(f, r, tx);
            })
          ).toEqual({ ok: false, code: 'forbidden' });
          expect(
            await r.client.begin(async tx => {
              expect(await prepareConsumption(f, r, tx)).toEqual({ ok: true });
              await tx`select pg_advisory_xact_lock_shared(hashtextextended('unleased-consumption-lock',0))`;
              return readConsumption(f, r, tx);
            })
          ).toEqual({ ok: false, code: 'forbidden' });
          await f.db`update b2a.consumption_bindings set member_user_id=${f.actor} where period_id=${r.period}`;
          expect(await preparedRead()).toEqual({ ok: true, eligible: false });
        });
      })
    );
  },
  30000
);

integration.for([false, true])(
  'B2a root revocation serializes creation of a second period binding, binder first=%s',
  { timeout: 30000 },
  async (readerFirst, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        const [first, second] = await twoRowConsumptionSource(f);
        expect(first.list).toBe(second.list);
        expect(first.row).not.toBe(second.row);
        expect(first.subject.member_user_id).not.toBe(second.subject.member_user_id);
        for (const [index, source] of [first, second].entries()) {
          expect(
            await withCommandLocks(source, tx => verify(source, tx, 'two-row-verify-' + index))
          ).toMatchObject({ ok: true, status: 'verified' });
          await seedAddressMapping(source);
        }
        expect(
          await withDecisionLocks(first, o, tx => decide(first, o, tx, true, 'two-row-approve'))
        ).toMatchObject({ ok: true, status: 'approved' });
        const [proof] = await f.db`select
        (select count(*)::int from public.membership_import_rows where list_id=${first.list}) as rows,
        (select count(*)::int from b2a.finance_versions where list_id=${first.list} and revision=1) as finance,
        (select count(*)::int from b2a.row_versions where list_id=${first.list} and row_revision=1) as admitted,
        (select count(*)::int from public.membership_prior_paid_list_revisions where list_id=${first.list} and revision=1) as approvals`;
        expect(proof).toEqual({ rows: 2, finance: 2, admitted: 2, approvals: 1 });
        await installInvalidationCommands(f.db, f.owner);
        await f.db`grant execute on function b2a.revoke_list(text,text,text,text,text,text,text) to ${f.db(o.login)}`;
        await withConsumptionReader(first, async firstReader => {
          await withConsumptionReader(
            second,
            async secondReader => {
              expect(firstReader.period).not.toBe(secondReader.period);
              expect(firstReader.actor).not.toBe(secondReader.actor);
              const readerAction = (
                source: CommandFixture,
                reader: typeof firstReader
              ): Action => ({
                client: reader.client,
                prepare: async tx => {
                  expect(await prepareConsumption(source, reader, tx)).toEqual({ ok: true });
                },
                run: tx => readConsumption(source, reader, tx),
              });
              const firstRead = readerAction(first, firstReader);
              const secondRead = readerAction(second, secondReader);
              expect(
                await firstRead.client.begin(async tx => {
                  await firstRead.prepare(tx);
                  return firstRead.run(tx);
                })
              ).toEqual({ ok: true, eligible: true });
              expect(
                await secondRead.client.begin(async tx => {
                  await secondRead.prepare(tx);
                  return secondRead.run(tx);
                })
              ).toEqual({ ok: true, eligible: false });
              expect(
                await f.db`select period_id from b2a.consumption_bindings where period_id=${secondReader.period}`
              ).toHaveLength(0);
              expect(
                await secondReader.client.begin(tx => bindConsumption(second, secondReader, tx))
              ).toEqual({ ok: false, code: 'forbidden' });
              expect(
                await secondReader.client.begin(async tx => {
                  expect(await prepareConsumption(second, secondReader, tx)).toEqual({ ok: true });
                  const [{ result }] =
                    await tx`select b2a.bind_eligible(${secondReader.actor},${f.tenant},'foreign-session',${secondReader.period},${second.row}) as result`;
                  return result;
                })
              ).toEqual({ ok: false, code: 'forbidden' });
              expect(
                await secondReader.client.begin(tx =>
                  bindConsumption(second, { ...secondReader, authority: f.authority }, tx)
                )
              ).toEqual({ ok: false, code: 'forbidden' });
              await expect(secondReader.client`insert into b2a.consumption_bindings values
                (${secondReader.period},${second.tenant},${second.list},${second.row},${secondReader.actor})`).rejects.toThrow();
              const binder: Action = {
                ...secondRead,
                run: async tx => {
                  const result = await bindConsumption(second, secondReader, tx);
                  if (result.ok)
                    expect(await readConsumption(second, secondReader, tx)).toEqual({
                      ok: true,
                      eligible: true,
                    });
                  return result;
                },
              };
              const writer: Action = {
                client: o.client,
                prepare: async tx => {
                  const [{ prepared }] =
                    await tx`select b2a.prepare(${tx.array([o.assignment])}::text[],${tx.array([first.list])}::text[],'{}'::text[]) as prepared`;
                  expect(prepared).toEqual({ ok: true });
                },
                run: tx => revoke(first, o, tx),
              };
              const outcomes = readerFirst
                ? await orderedConsumption(f, binder, writer, true)
                : await orderedConsumption(f, writer, binder, false);
              expect(outcomes[readerFirst ? 1 : 0]).toMatchObject({ ok: true, status: 'revoked' });
              expect(outcomes[readerFirst ? 0 : 1]).toEqual(
                readerFirst ? { ok: true, eligible: true } : { ok: false, code: 'ineligible' }
              );
              const created =
                await f.db`select tenant_id,list_id,import_row_id,member_user_id from b2a.consumption_bindings where period_id=${secondReader.period}`;
              expect([...created]).toEqual(
                readerFirst
                  ? [
                      {
                        tenant_id: second.tenant,
                        list_id: second.list,
                        import_row_id: second.row,
                        member_user_id: secondReader.actor,
                      },
                    ]
                  : []
              );
              for (const read of [firstRead, secondRead]) {
                expect(
                  await read.client.begin(async tx => {
                    await read.prepare(tx);
                    return read.run(tx);
                  })
                ).toEqual({ ok: true, eligible: false });
              }
              const [terminal] = await f.db`select
            (select count(*)::int from public.membership_prior_paid_list_revisions where list_id=${first.list} and revision=2) as roots,
            (select count(*)::int from b2a.row_versions where list_id=${first.list} and row_revision=1) as preserved_rows,
            (select count(*)::int from b2a.finance_versions where list_id=${first.list} and revision=1) as preserved_finance`;
              expect(terminal).toEqual({ roots: 1, preserved_rows: 2, preserved_finance: 2 });
            },
            { reuseSchema: true, seedBinding: false }
          );
        });
      })
    );
  }
);
