import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../src/disposable-client';
import { waitForLockWaiters } from './exchange-rates-lock.fixture';
import { insert, uid, type Row } from './sponsor-seed.test-support';
import { asPrincipal, deciderOf, digest, staffOf } from './wp09-import.fixture';
import { denied, incomplete, receiptTable, withWp18 } from './wp18-import-rls.harness';
import {
  audit,
  decideDirect,
  directList,
  grant,
  insertTimedEvidence,
  submitDirect,
} from './wp18-import.fixture';

test('WP-18 decision constraints and competing delegates', async t => {
  await withWp18(t, async ({ owner, db, url, a, b, staff, admin, submit, list, read }) => {
    await t.test('one successor per rejected list and one decision per tenant key', async () => {
      const first = await submit();
      const next = await submit();
      const key = uid();
      await asPrincipal(db, admin, tx =>
        decideDirect(tx, a, first.list.id, a.decider, a.decide, 'rejected', key)
      );
      await assert.rejects(
        asPrincipal(db, admin, tx =>
          decideDirect(tx, a, next.list.id, a.decider, a.decide, 'approved', key)
        ),
        { code: '23505', constraint_name: 'wp18_decide_key_uq' }
      );
      const successor = () =>
        asPrincipal(db, staff, async tx => {
          const pending = await directList(tx, a);
          await insertTimedEvidence(tx, receiptTable, {
            ...pending.receipt,
            previous_list_id: first.list.id,
          });
          await audit(tx, pending.receipt);
          return pending;
        });
      const replacement = await successor();
      await assert.rejects(successor(), { code: '23505', constraint_name: 'wp18_predecessor_uq' });
      await assert.rejects(
        insertTimedEvidence(db, receiptTable, { ...replacement.receipt, id: uid() }),
        { code: '23505', constraint_name: 'wp18_list_operation_uq' }
      );
      const base = await db.begin(tx => directList(tx, a));
      for (const patch of Array.of<Row>(
        { actor_id: b.staff },
        { assignment_id: a.decide },
        { digest: digest('different') },
        { previous_list_id: b.staff }
      )) {
        await assert.rejects(insertTimedEvidence(db, receiptTable, { ...base.receipt, ...patch }), {
          code: '23503',
        });
      }
      for (const patch of Array.of<Row>(
        { outcome: 'rejected', operation: 'decide', reason_code: null },
        { outcome: 'rejected', operation: 'decide', reason_code: 'unknown' }
      )) {
        await assert.rejects(
          insertTimedEvidence(db, receiptTable, { ...base.receipt, ...patch }),
          incomplete
        );
      }
    });
    await t.test(
      'two locked delegates race in both orders, one receipt and one audit survive',
      async () => {
        await withDisposableClient(
          url.href,
          { applicationName: 'wp18_racing_delegate' },
          async second => {
            for (const [winner, loser] of [
              ['approved', 'rejected'],
              ['rejected', 'approved'],
              ['approved', 'approved'],
            ]) {
              for (const reverse of [false, true]) {
                const { list: pending } = await submit();
                const [one, two] = reverse ? [a.other, a.decider] : [a.decider, a.other];
                const [g1, g2] = reverse ? [a.otherGrant, a.decide] : [a.decide, a.otherGrant];
                let rival: Promise<unknown> | undefined;
                await asPrincipal(db, { ...admin, actor: one }, async tx => {
                  const [{ pid }] = await tx`select pg_backend_pid() as pid`;
                  assert.equal(await decideDirect(tx, a, pending.id, one, g1, winner), true);
                  rival = asPrincipal(second, { ...admin, actor: two }, other =>
                    decideDirect(other, a, pending.id, two, g2, loser)
                  );
                  await waitForLockWaiters(owner, pid, 1);
                });
                assert.equal(await rival, false);
                const [effect] = await second`select decision,decided_by,
              (select count(*)::int from membership_import_receipts where list_id=l.id and operation='decide') as receipts,
              (select count(*)::int from audit_log where entity_id=l.id and action<>'member_import.submitted') as audits,
              (select count(*)::int from membership_prior_paid_list_revisions where list_id=l.id) as revisions
              from membership_import_lists l where id=${pending.id}`;
                assert.deepEqual(effect, {
                  decision: winner,
                  decided_by: one,
                  receipts: 1,
                  audits: 1,
                  revisions: winner === 'approved' ? 1 : 0,
                });
              }
            }
          }
        );
      }
    );
    await t.test('revision 2, changed assignment and repeated decisions are refused', async () => {
      assert.equal(
        await asPrincipal(db, admin, tx =>
          decideDirect(tx, a, list.id, a.decider, a.decide, 'approved')
        ),
        true
      );
      // Approved non-office lists and revisions remain invisible in both deciders' contexts.
      const ordinary = await db`SELECT revision FROM public.membership_prior_paid_list_revisions
        WHERE list_id = ${list.id}`;
      assert.equal(ordinary.length, 1);
      const { list: away } = await asPrincipal(db, staffOf(b), tx => submitDirect(tx, b));
      const awayAdmin = deciderOf(b);
      assert.equal(
        await asPrincipal(db, awayAdmin, tx =>
          decideDirect(tx, b, away.id, b.decider, b.decide, 'approved')
        ),
        true
      );
      for (const principal of [admin, awayAdmin]) {
        await asPrincipal(
          db,
          { ...principal, dbRole: 'interdomestik_office_billing_owner' },
          async tx => {
            assert.equal(
              (
                await tx`SELECT id FROM public.membership_import_lists
                WHERE id IN (${list.id}, ${away.id})`
              ).length,
              0
            );
            assert.equal(
              (
                await tx`SELECT revision FROM public.membership_prior_paid_list_revisions
                WHERE list_id IN (${list.id}, ${away.id})`
              ).length,
              0
            );
          }
        );
      }
      // Probe each denied projection in its own transaction.
      for (const column of [
        'template_version',
        'canonicalization_version',
        'decided_by',
        'decided_at',
      ]) {
        await assert.rejects(
          db.begin(async tx => {
            await tx`SET LOCAL ROLE interdomestik_office_billing_owner`;
            await tx`SELECT ${tx(column)} FROM public.membership_import_lists`;
          }),
          { ...denied, message: /^permission denied for table membership_import_lists$/u }
        );
      }
      await assert.rejects(
        db.begin(async tx => {
          await tx`SET LOCAL ROLE interdomestik_office_billing_owner`;
          await tx`SELECT id FROM public.membership_import_receipts`;
        }),
        { ...denied, message: /^permission denied for table membership_import_receipts$/u }
      );
      assert.equal((await read(admin)).length, 1);
      assert.equal((await read(staff)).length, 1);
      assert.equal(
        await asPrincipal(db, admin, tx =>
          decideDirect(tx, a, list.id, a.decider, a.decide, 'rejected')
        ),
        false
      );
      await assert.rejects(
        asPrincipal(
          db,
          admin,
          tx => tx`insert into membership_prior_paid_list_revisions
        (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,actor_user_id,occurred_at)
        values (${a.tenant},${a.entity},${list.id},${list.origin},${list.digest},2,'revoked',${a.decider},clock_timestamp())`
        ),
        denied
      );
      await db`update membership_import_assignments set revoked_at=now(),revoked_by=${a.user} where id=${a.decide}`;
      await grant(db, a, a.decider, 'decision', 'direct');
      assert.equal((await read(admin)).length, 0);
    });
    await t.test(
      'delegated tenant settings never give Billing access to direct imports',
      async () => {
        const dbRole = 'interdomestik_office_billing_owner';
        for (const scope of [a, b]) {
          const recorder = staffOf(scope);
          const decider = deciderOf(scope);
          // Leave a valid, unoccupied second position for the row INSERT probe.
          const pending = await asPrincipal(db, recorder, tx =>
            submitDirect(tx, scope, { row_count: 2 })
          );
          let decisionGrant: string | undefined;
          for (const principal of [recorder, decider]) {
            const visible = await asPrincipal(
              db,
              principal,
              tx => tx<{ id: string }[]>`SELECT a.id
                FROM membership_import_lists l JOIN membership_import_rows r ON r.list_id = l.id
                JOIN membership_import_assignments a ON a.tenant_id = l.tenant_id
                  AND a.legal_entity_id = l.legal_entity_id AND a.source_key = l.source_key
                WHERE l.id = ${pending.list.id} AND r.id = ${pending.row.id}
                  AND a.staff_user_id = ${principal.actor} AND a.revoked_at IS NULL`
            );
            assert.equal(visible.length, 1);
            if (principal === decider) decisionGrant = visible[0].id;
            const billing = { ...principal, dbRole };
            await asPrincipal(db, billing, async tx => {
              // Both tenants contain only non-office imports, including sponsor assignments.
              assert.equal((await tx`SELECT id FROM membership_import_lists`).length, 0);
              assert.equal((await tx`SELECT id FROM membership_import_rows`).length, 0);
              assert.equal((await tx`SELECT id FROM membership_import_assignments`).length, 0);
            });
            for (const [entity, action] of [
              ['membership_import_list', 'member_import.submitted'],
              ['membership_import_list', 'office_registration.submit'],
              ['office_registration', 'office_registration.unknown'],
            ]) {
              await assert.rejects(
                asPrincipal(
                  db,
                  billing,
                  tx => tx`INSERT INTO audit_log
                    (id, tenant_id, actor_id, action, entity_type, entity_id)
                    VALUES (${uid()}, ${scope.tenant}, ${principal.actor}, ${action}, ${entity}, ${pending.list.id})`
                ),
                { ...denied, message: /row-level security policy .*for table "audit_log"/u }
              );
            }
          }
          const writer = { ...recorder, dbRole };
          await assert.rejects(
            asPrincipal(db, writer, tx => directList(tx, scope)),
            {
              ...denied,
              message: /row-level security policy .*for table "membership_import_lists"/u,
            }
          );
          const second = {
            ...pending.row,
            id: uid(),
            source_row: 2,
            email_alias_key: digest(uid()),
          };
          await assert.rejects(
            asPrincipal(db, writer, tx => insert(tx, 'membership_import_rows', second)),
            {
              ...denied,
              message: /row-level security policy .*for table "membership_import_rows"/u,
            }
          );
          await asPrincipal(db, recorder, tx => insert(tx, 'membership_import_rows', second));
          await asPrincipal(db, { ...decider, dbRole }, async tx => {
            // RETURNING decided_at would fail on its column ACL before RLS runs.
            const changed = await tx`UPDATE membership_import_lists SET decision = 'approved',
              decided_by = ${scope.decider}, decided_at = clock_timestamp(), decided_digest = digest
              WHERE tenant_id = ${scope.tenant} AND id = ${pending.list.id} AND decision IS NULL
              RETURNING id`;
            assert.equal(changed.length, 0);
          });
          await asPrincipal(db, decider, async tx => {
            assert.ok(decisionGrant);
            assert.equal(
              await decideDirect(
                tx,
                scope,
                pending.list.id,
                scope.decider,
                decisionGrant,
                'approved'
              ),
              true
            );
          });
        }
      }
    );
  });
});
