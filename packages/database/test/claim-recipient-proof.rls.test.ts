import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import type { TransactionSql } from 'postgres';

import { withDomainPools } from './claim-correspondence-domain.fixture';
import {
  foreignActor,
  homeActor,
  outboundInput,
  restricted,
  unique,
  withRegisterDb,
  type Connection,
} from './claim-correspondence.fixture';

import {
  badDocument,
  badEvent,
  conflict,
  correct,
  dispatch,
  fixture,
  hour,
  observe,
  refusal,
  reserve,
  staff,
} from './claim-recipient-proof-sql.fixture';
import {
  proveCorrectionRace,
  proveEvidenceRace,
  proveIsolationRefused,
  proveRepeatableRead,
  proveStaleSnapshot,
} from './claim-recipient-proof-races.fixture';
import {
  proveDatabaseOrder,
  proveReplayBeforeEvidence,
  proveSuppliedTimes,
} from './claim-recipient-proof-evidence.fixture';
import {
  proveDispatchCommandFileLoss,
  proveDispatchCommandRace,
  proveDispatchCommandScope,
} from './claim-recipient-proof-dispatch.fixture';
import { proveFilteredOwner, proveHiddenDecision } from './claim-recipient-proof-hidden.fixture';
import {
  proveBlankText,
  proveEveryCodePoint,
  proveOfficeReceiptCommand,
  proveOfficeReceiptText,
  proveOtherReferences,
  proveReferenceBoundary,
  proveReferenceCharacters,
  proveShortOfficeReceipts,
} from './claim-recipient-proof-text.fixture';
import {
  proveCommands,
  proveEarlierReceivedEvidence,
  proveReplyFollowUp,
} from './claim-recipient-proof.fixture';
import { setup } from './claim-correspondence-inbound-pilot.fixture';
import { overlap } from './pool-proof.fixture';

async function proveObservations(t: TestContext, connections: Connection) {
  const { admin, runtime } = connections;
  const { claim, bases } = await fixture(connections);
  const entry = { ...outboundInput(claim, bases), occurred_at: hour(9), follow_up_at: hour(10) };
  const command = <T>(run: (tx: TransactionSql) => Promise<T>) =>
    restricted(runtime, async tx => {
      await staff(tx);
      return run(tx);
    });
  await command(tx => dispatch(tx, entry));

  await t.test('D1, correction C1, then D2. Only the current delivery is active', async () => {
    const correlation = randomUUID();
    const [d1] = await command(tx => observe(tx, entry, 'delivered', hour(10), correlation));
    assert.equal(
      (await command(tx => observe(tx, entry, 'delivered', hour(10), correlation))).length,
      0
    );
    await assert.rejects(
      command(tx => observe(tx, entry, 'delivered', hour(11), correlation)),
      conflict
    );
    await assert.rejects(
      command(tx => observe(tx, entry, 'delivered', hour(11))),
      conflict
    );
    const [c1] = await command(tx => correct(tx, entry, d1.id));
    await assert.rejects(
      command(tx => correct(tx, entry, d1.id)),
      unique('claim_observations_correction_uq')
    );
    await assert.rejects(
      command(tx => correct(tx, entry, c1.id)),
      conflict
    );
    const [d2] = await command(tx => observe(tx, entry, 'delivered', hour(11)));
    const [state] = await command(
      tx => tx`select active_delivered_id, version
      from claim_correspondence_dispatch_proofs where correspondence_id = ${entry.id}`
    );
    assert.deepEqual(state, { active_delivered_id: d2.id, version: 3 });
    assert.equal(
      (await admin`select from audit_log where entity_id in ${admin([d1.id, c1.id, d2.id])}`)
        .length,
      3
    );
    await command(tx => correct(tx, entry, d2.id));
    const [correctedState] = await command(
      tx => tx`select active_delivered_id, version
      from claim_correspondence_dispatch_proofs where correspondence_id = ${entry.id}`
    );
    assert.deepEqual(correctedState, { active_delivered_id: null, version: 4 });
  });

  await t.test('refuses before-dispatch receipt evidence and a future observation', async () => {
    await assert.rejects(
      command(tx => observe(tx, entry, 'acknowledged', hour(8))),
      badEvent
    );
    await assert.rejects(
      command(tx => observe(tx, entry, 'acknowledged', new Date(Date.now() + 60000).toISOString())),
      badEvent
    );
    await assert.rejects(
      command(tx => observe(tx, entry, 'acknowledged', hour(12), randomUUID(), randomUUID())),
      badDocument
    );
  });

  await t.test(
    'every other role and an unassigned or injected staff principal are denied',
    async () => {
      const unassigned = 'wp12-recipient-unassigned';
      await admin`insert into "user" (id, tenant_id, name, email, role, "emailVerified", "createdAt", "updatedAt")
      values (${unassigned}, ${claim.tenant}, 'Unassigned fixture', 'unassigned-proof@example.test',
        'staff', true, now(), now())`;
      const denials = [
        ...['admin', 'super_admin', 'tenant_admin', 'branch_manager', 'agent', 'member'].map(
          role => [homeActor, role]
        ),
        [unassigned, 'staff'],
        [foreignActor, 'staff'],
        ['', 'staff'],
      ];
      for (const [actor, role] of denials) {
        const run = <T>(work: (tx: TransactionSql) => Promise<T>) =>
          restricted(runtime, async tx => {
            await staff(tx, actor, role);
            return work(tx);
          });
        const rows = await run(
          tx => tx`select from claim_correspondence_dispatch_proofs
        where correspondence_id = ${entry.id}`
        );
        assert.equal(rows.length, 0, role);
        await assert.rejects(
          run(tx => observe(tx, entry, 'acknowledged', hour(12))),
          refusal
        );
        await assert.rejects(
          run(tx => reserve(tx, outboundInput(claim, bases))),
          refusal
        );
      }
      await assert.rejects(
        command(
          tx => tx`update claim_correspondence_dispatch_proofs set version = 100
      where correspondence_id = ${entry.id}`
        ),
        { code: '42501' }
      );
      await assert.rejects(
        command(
          tx => tx`delete from claim_correspondence_observations
      where correspondence_id = ${entry.id}`
        ),
        { code: '42501' }
      );
      await assert.rejects(
        command(
          tx => tx`insert into claim_correspondence_dispatch_files
      values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, 'fake', now())`
        ),
        { code: '42501' }
      );
    }
  );
}

test('WP-12 recipient proof under the provisioned restricted role', async t => {
  await withRegisterDb(
    t,
    async connections => {
      await proveObservations(t, connections);
      await proveRepeatableRead(t, connections);
      await t.test(
        'a stale correction cannot clear its replacement through another connection',
        () => proveCorrectionRace(connections)
      );
      await setup(connections);
      await withDomainPools(connections.admin, connections.runtime, async () => {
        const proofs = [
          ['1 a pre-dispatch PDF with supplied later times proves nothing', proveSuppliedTimes],
          ['1 database times alone put a file after its dispatch', proveDatabaseOrder],
          ['2 a stale snapshot cannot miss contradictory evidence', proveStaleSnapshot],
          ['2 every write of the proof refuses repeatable read', proveIsolationRefused],
          ['2 registration and acknowledgment wait for each other', proveEvidenceRace],
          ['3 an office receipt with a trailing tab is refused', proveOfficeReceiptCommand],
          ['3 no spelling of an office receipt proves an event', proveOfficeReceiptText],
          ['3 no code point hides the letters and digits of the number', proveEveryCodePoint],
          ['3 another reference stays valid beside an office receipt', proveOtherReferences],
          ['3 outside the boundary: look-alike, joined label, added digit', proveReferenceBoundary],
          ['3 a short office receipt is refused only as a whole', proveShortOfficeReceipts],
          ['3 a stored reference holds no hidden character', proveReferenceCharacters],
          ['3 text of invisible characters counts as empty', proveBlankText],
          ['a decision hidden from the assigned staff still refuses', proveHiddenDecision],
          ['a trigger owner bound by row rules refuses instead', proveFilteredOwner],
          ['4 an exact replay keeps its first answer', proveReplayBeforeEvidence],
          [
            'concurrent dispatches and a lost answer keep one entry, manifest and audit',
            proveDispatchCommandRace,
          ],
          [
            'the dispatch command refuses a removed or replaced file without partial effects',
            proveDispatchCommandFileLoss,
          ],
          [
            'the proof commands refuse other tenant, other branch and unassigned staff',
            proveDispatchCommandScope,
          ],
        ] as const;
        for (const [name, prove] of proofs) await t.test(name, () => prove(connections));
        await t.test(
          'a sealed pre-dispatch PDF and an office receipt cannot prove acknowledgment',
          () => proveEarlierReceivedEvidence(connections)
        );
        await t.test(
          'only real replies affect follow-up and an automated receipt is never a reply',
          () => proveReplyFollowUp(connections)
        );
        await t.test(
          'proof and observation commands replay exactly through the restricted pool',
          () => proveCommands(connections)
        );
      });
    },
    overlap('claim-recipient-proof', 2),
    true
  );
});
