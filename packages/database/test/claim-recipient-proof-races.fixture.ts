import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';

import { runtimePid, waitUntilBlocked } from './claim-correspondence-domain.fixture';
import { outboundInput, restricted, type Connection } from './claim-correspondence.fixture';
import {
  approvedPdf,
  receivedCase,
  registerPdf,
  sendDispatch,
} from './claim-recipient-proof-evidence.fixture';
import {
  badDocument,
  badEvent,
  correct,
  dispatch,
  fixture,
  hour,
  observe,
  reserve,
  staff,
  wrongIsolation,
} from './claim-recipient-proof-sql.fixture';
import { runSequentially } from './in-order';

export async function proveRepeatableRead(t: TestContext, connections: Connection) {
  const { runtime } = connections;
  await runSequentially(['acknowledged', 'delivered'] as const, async first => {
    await t.test(
      `a repeatable-read ${first === 'acknowledged' ? 'delivery' : 'acknowledgment'} is refused before it reads`,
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
          wrongIsolation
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
  });
}

export async function proveCorrectionRace(connections: Connection) {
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
    wrongIsolation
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

async function sentWithPdf(connections: Connection) {
  const { claim, bases } = await receivedCase(connections);
  const entry = await sendDispatch(connections, claim, bases);
  const document = await approvedPdf(connections, claim);
  await registerPdf(connections, claim, document, { occurred_at: hour(10) });
  return { claim, bases, entry, document };
}

export async function proveStaleSnapshot(connections: Connection) {
  // Astra 2: dispatch 09:00, PDF 10:00. A takes its snapshot, B registers the same PDF against an
  // earlier 08:00 receipt and commits, A acknowledges at 12:00.
  const { runtime } = connections;
  const { claim, entry, document } = await sentWithPdf(connections);
  await assert.rejects(
    restricted(
      runtime,
      async a => {
        await staff(a);
        await a`select version from claim_correspondence_dispatch_proofs
          where correspondence_id = ${entry.id}`;
        await registerPdf(connections, claim, document, { occurred_at: hour(8) });
        await observe(a, entry, 'acknowledged', hour(12), randomUUID(), document.id);
      },
      { isolation: 'repeatable read' }
    ),
    wrongIsolation
  );
}

export async function proveIsolationRefused(connections: Connection) {
  const { runtime } = connections;
  const { claim, bases, entry } = await sentWithPdf(connections);
  const [delivery] = await restricted(runtime, async tx => {
    await staff(tx);
    return observe(tx, entry, 'delivered', hour(10));
  });
  const writes: Parameters<typeof restricted>[1][] = [
    tx => reserve(tx, outboundInput(claim, bases)),
    tx => observe(tx, entry, 'acknowledged', hour(12)),
    tx => correct(tx, entry, delivery.id),
    tx => tx`select public.claim_recipient_proof_lock(${claim.tenant}, ${claim.id})`,
  ];
  await runSequentially(writes, async write => {
    await assert.rejects(
      restricted(
        runtime,
        async tx => {
          await staff(tx);
          await write(tx);
        },
        { isolation: 'repeatable read' }
      ),
      wrongIsolation
    );
  });
}

/** Runs `first` to its end, starts `second`, commits `first` once `second` waits for the case. */
async function inOrder(
  { admin, runtime }: Connection,
  first: Parameters<typeof restricted>[1],
  second: () => Promise<unknown>
) {
  let pending: Promise<unknown> | undefined;
  try {
    await restricted(runtime, async holder => {
      const [{ pid }] = await holder<{ pid: number }[]>`select pg_backend_pid() as pid`;
      await first(holder);
      pending = second();
      void pending.catch(() => {});
      await waitUntilBlocked(admin, () => runtimePid(admin, pid), pid);
    });
    await pending;
  } finally {
    await pending?.catch(() => {});
  }
}

export async function proveEvidenceRace(connections: Connection) {
  const { admin, runtime } = connections;
  await runSequentially(['registration', 'acknowledgment'] as const, async winner => {
    const { claim, entry, document } = await sentWithPdf(connections);
    const key = randomUUID();
    const acknowledge = (tx: Parameters<typeof observe>[0]) =>
      staff(tx).then(() => observe(tx, entry, 'acknowledged', hour(12), key, document.id));
    const earlier = { occurred_at: hour(8) };
    if (winner === 'registration') {
      await inOrder(
        connections,
        tx => registerPdf(connections, claim, document, earlier, tx),
        () => assert.rejects(restricted(runtime, acknowledge), badDocument)
      );
    } else {
      await inOrder(connections, acknowledge, () =>
        registerPdf(connections, claim, document, earlier)
      );
      // The later receipt is recorded, and a repeated acknowledgment stays the first one.
      assert.equal((await restricted(runtime, acknowledge)).length, 0);
    }
    const stored = await admin`select id from claim_correspondence_observations
      where correspondence_id = ${entry.id}`;
    assert.equal(stored.length, winner === 'registration' ? 0 : 1, winner);
    const links = await admin`select from claim_correspondence_received_documents
      where claim_document_id = ${document.id}`;
    assert.equal(links.length, 2, winner);
  });
}
