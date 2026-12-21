import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../src/disposable-client';
import { uid, type Row } from './sponsor-seed.test-support';
import { asPrincipal, digest } from './wp09-import.fixture';
import {
  denied,
  incomplete,
  receiptTable,
  START_IN_PAST,
  withWp18,
} from './wp18-import-rls.harness';
import { audit, directList, insertTimedEvidence, submitDirect } from './wp18-import.fixture';

test('WP-18 receipt and revision evidence', async t => {
  await withWp18(t, async ({ db, url, a, b, staff, admin, submit, list, receipt }) => {
    await t.test(
      'a subtransaction or an already committed parent cannot authorize a forged receipt',
      async () => {
        await assert.rejects(
          asPrincipal(db, staff, async tx => {
            const created = await tx.savepoint(sp => directList(sp, a));
            await insertTimedEvidence(tx, receiptTable, created.receipt);
          }),
          denied
        );
        // Start the claimant first. The historical parent's exact time is INSIDE its clock window.
        await assert.rejects(
          asPrincipal(db, staff, async tx => {
            const created = await dbOwnerList();
            const [witness] =
              await tx`select submitted_at between transaction_timestamp() and clock_timestamp() as timely
          from membership_import_lists where id=${created.list.id}`;
            assert.equal(witness.timely, true);
            await insertTimedEvidence(tx, receiptTable, created.receipt);
          }),
          denied
        );
        async function dbOwnerList() {
          return withDisposableClient(
            url.href,
            { applicationName: 'wp18_historical_parent' },
            client => client.begin(tx => directList(tx, a))
          );
        }
      }
    );
    await t.test(
      'every malformed append aborts its list, including forged predecessor and missing audit',
      async () => {
        for (const patch of Array.of<Row>(
          { digest: digest('wrong') },
          { actor_id: a.other },
          { assignment_id: a.decide },
          { assignment_id: b.submit },
          { operation_key: uid() },
          { occurred_at: START_IN_PAST },
          { previous_list_id: list.id }
        )) {
          await assert.rejects(
            asPrincipal(db, staff, async tx => {
              const item = await directList(tx, a);
              await insertTimedEvidence(tx, receiptTable, { ...item.receipt, ...patch });
            }),
            denied
          );
        }
        for (const patch of Array.of<Row>(
          { request_mac: 'bad' },
          { reason_code: 'duplicate' },
          { operation_key: ' ' },
          { operation_key: 'x'.repeat(256) },
          { operation: 'forged' },
          { outcome: 'approved' },
          { previous_list_id: list.id },
          { origin: 'new_company' },
          { digest: 'x' }
        )) {
          await assert.rejects(
            insertTimedEvidence(db, receiptTable, { ...receipt, id: uid(), ...patch }),
            incomplete
          );
        }
        await assert.rejects(
          insertTimedEvidence(db, receiptTable, { ...receipt, id: uid(), occurred_at: 'infinity' }),
          { ...incomplete, constraint_name: 'wp18_time_ck' }
        );
        await assert.rejects(
          asPrincipal(db, staff, tx => directList(tx, a)),
          incomplete
        );
        await assert.rejects(
          asPrincipal(db, staff, async tx => {
            const item = await directList(tx, a);
            await insertTimedEvidence(tx, receiptTable, item.receipt);
          }),
          incomplete
        );
        await assert.rejects(submit({ upload_list_count: 2 }), incomplete);
        await assert.rejects(submit({ canonicalization_version: 'other' }), denied);
        await assert.rejects(
          asPrincipal(db, staff, async tx => {
            const first = await submitDirect(tx, a, { upload_list_count: 2 });
            const second = await directList(tx, a, {
              upload_list_count: 2,
              upload_position: 2,
              upload_key: first.list.upload_key,
              upload_fingerprint: first.list.upload_fingerprint,
            });
            await insertTimedEvidence(tx, receiptTable, {
              ...second.receipt,
              request_mac: digest('changed'),
            });
            await audit(tx, second.receipt);
          }),
          incomplete
        );
      }
    );
    await t.test(
      'approval cannot be appended to an older receipt or committed without revision one',
      async () => {
        const { list: pending } = await submit();
        const decideWithoutRevision = async (tx: import('./sponsor-seed.test-support').Tx) => {
          const [decided] =
            await tx`update membership_import_lists set decision='approved',decided_by=${a.decider},
          decided_digest=digest,decided_at=clock_timestamp() where id=${pending.id} returning decided_at::text as instant`;
          const record = {
            tenant_id: a.tenant,
            legal_entity_id: a.entity,
            list_id: pending.id,
            origin: pending.origin,
            digest: pending.digest,
            occurred_at: decided.instant,
          };
          const event = {
            ...record,
            id: uid(),
            actor_id: a.decider,
            assignment_id: a.decide,
            operation: 'decide',
            operation_key: uid(),
            outcome: 'approved',
            request_mac: digest('request'),
          };
          await insertTimedEvidence(tx, receiptTable, event);
          await audit(tx, event);
          return { ...record, actor_user_id: a.decider, revision: 1, event_kind: 'approved' };
        };
        await assert.rejects(asPrincipal(db, admin, decideWithoutRevision), incomplete);
        await assert.rejects(
          asPrincipal(db, admin, async tx => {
            const revision = await withDisposableClient(
              url.href,
              { applicationName: 'wp18_older_receipt' },
              client => client.begin(decideWithoutRevision)
            );
            const [witness] =
              await tx`select occurred_at between transaction_timestamp() and clock_timestamp() as timely
          from membership_import_receipts where operation='decide' and list_id=${pending.id}`;
            assert.equal(witness.timely, true);
            await insertTimedEvidence(tx, 'membership_prior_paid_list_revisions', revision);
          }),
          denied
        );
      }
    );
    await t.test(
      'a decision committed by another connection cannot authorize a forged decide receipt',
      async () => {
        let timely = false;
        await assert.rejects(
          asPrincipal(db, admin, async tx => {
            // Only the second connection updates the parent, after the claimant has started.
            const [decided] = await withDisposableClient(
              url.href,
              { applicationName: 'wp18_historical_decision' },
              client => client`update membership_import_lists set decision='approved',decided_by=${a.decider},
              decided_digest=digest,decided_at=clock_timestamp() where id=${list.id} returning decided_at::text as instant`
            );
            const [witness] =
              await tx`select decided_at between transaction_timestamp() and clock_timestamp() as timely
            from membership_import_lists where id=${list.id}`;
            timely = witness.timely;
            await insertTimedEvidence(tx, receiptTable, {
              ...receipt,
              id: uid(),
              actor_id: a.decider,
              assignment_id: a.decide,
              operation: 'decide',
              operation_key: uid(),
              outcome: 'approved',
              request_mac: digest('request'),
              occurred_at: decided.instant,
            });
          }),
          denied
        );
        assert.equal(timely, true);
      }
    );
  });
});
