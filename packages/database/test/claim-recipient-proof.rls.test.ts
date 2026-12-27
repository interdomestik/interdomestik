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
  proveCommands,
  proveEarlierReceivedEvidence,
  proveReplyFollowUp,
} from './claim-recipient-proof.fixture';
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

async function proveRepeatableRead(t: TestContext, connections: Connection) {
  const { runtime } = connections;
  for (const first of ['acknowledged', 'delivered'] as const) {
    await t.test(
      `repeatable-read snapshot refuses stale ${first === 'acknowledged' ? 'delivery' : 'acknowledgment'}`,
      async () => {
        const { claim, bases } = await fixture(connections);
        const entry = { ...outboundInput(claim, bases), occurred_at: hour(9) };
        await restricted(runtime, async tx => {
          await staff(tx);
          await dispatch(tx, entry);
        });
        const second = first === 'acknowledged' ? 'delivered' : 'acknowledged';
        const firstTime = first === 'acknowledged' ? 10 : 11;
        const secondTime = first === 'acknowledged' ? 11 : 10;
        await assert.rejects(
          restricted(
            runtime,
            async stale => {
              await staff(stale);
              const [before] = await stale`select version from claim_correspondence_dispatch_proofs
            where correspondence_id = ${entry.id}`;
              assert.equal(before.version, 0);
              await restricted(runtime, async fresh => {
                await staff(fresh);
                const [firstPid] = await stale`select pg_backend_pid() as pid`;
                const [secondPid] = await fresh`select pg_backend_pid() as pid`;
                assert.notEqual(firstPid.pid, secondPid.pid);
                await observe(fresh, entry, first, hour(firstTime));
              });
              await observe(stale, entry, second, hour(secondTime));
            },
            { isolation: 'repeatable read' }
          ),
          { code: '40001' }
        );
        await assert.rejects(
          restricted(runtime, async tx => {
            await staff(tx);
            await observe(tx, entry, second, hour(secondTime));
          }),
          badEvent
        );
        await restricted(runtime, async tx => {
          await staff(tx);
          const valid = first === 'acknowledged' ? 9 : 12;
          await observe(tx, entry, second, hour(valid));
        });
      }
    );
  }
}

async function proveCorrectionRace(connections: Connection) {
  const { runtime } = connections;
  const { claim, bases } = await fixture(connections);
  const entry = { ...outboundInput(claim, bases), occurred_at: hour(9) };
  const first = await restricted(runtime, async tx => {
    await staff(tx);
    await dispatch(tx, entry);
    const [delivery] = await observe(tx, entry, 'delivered', hour(10));
    return delivery.id;
  });
  const correctionKey = randomUUID();
  await assert.rejects(
    restricted(
      runtime,
      async old => {
        await staff(old);
        const [snapshot] =
          await old`select active_delivered_id from claim_correspondence_dispatch_proofs
      where correspondence_id = ${entry.id}`;
        assert.equal(snapshot.active_delivered_id, first);
        await restricted(runtime, async fresh => {
          await staff(fresh);
          await correct(fresh, entry, first, correctionKey);
          await observe(fresh, entry, 'delivered', hour(11));
        });
        await correct(old, entry, first);
      },
      { isolation: 'repeatable read' }
    ),
    { code: '40001' }
  );
  await restricted(runtime, async tx => {
    await staff(tx);
    assert.equal((await correct(tx, entry, first, correctionKey)).length, 0);
    const [state] =
      await tx`select active_delivered_id, version from claim_correspondence_dispatch_proofs
      where correspondence_id = ${entry.id}`;
    assert.ok(state.active_delivered_id);
    assert.notEqual(state.active_delivered_id, first);
    assert.equal(state.version, 3);
  });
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
      await withDomainPools(connections.admin, connections.runtime, async () => {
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
