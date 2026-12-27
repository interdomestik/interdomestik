// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  installStore,
  listId,
  recordDecision,
  replaceAssignment,
  reset,
  schedule,
} from './portal-store.test-support';
import { authorityOf, context, entity, scope } from './portal-unit.test-support';
import { decisionMac, type Scope } from './protocol.server';
import { openImportReviewPortal } from './review.server';

installStore();
const reject = { choice: 'rejected', reason: 'duplicate' } as const;
const target = { entity, listId };
const portal = () =>
  openImportReviewPortal(context('session-a', authorityOf('delegate', 'tenant_admin')))!;

/** A confirmed request, prepared through the portal while the list was pending. */
async function prepared() {
  const loaded = await portal().review({ mode: 'load', ...target });
  if (!loaded.ok || loaded.value.status !== 'pending') throw new Error(JSON.stringify(loaded));
  const { view } = loaded.value;
  const ready = await portal().review({ mode: 'prepare', ...target, ...reject, view });
  if (!ready.ok || ready.value.status !== 'ready') throw new Error(JSON.stringify(ready));
  const { key, intent, proof } = ready.value;
  const retained = { ...target, ...reject, key, intent };
  return { view, retained, attempt: { ...retained, proof, confirmed: true } };
}
/** The same request, committed by another call of `actor`. */
function commit(key: string, actor = 'delegate') {
  const s: Scope = { ...scope(), actor, role: 'tenant_admin' };
  const mac = decisionMac(s, {
    operation: 'decide',
    ...target,
    key,
    digest: 'd'.repeat(64),
    ...reject,
  });
  recordDecision({ by: actor, key, mac, outcome: 'rejected', reason: reject.reason });
}
const unknown = { ok: false, code: 'unknown' };

describe('an assignment replaced between the reads of one review request', () => {
  it('leaves a decision unknown that an identical request committed', async () => {
    const { retained, attempt } = await prepared();
    // The receipt read and the preflight pass; the other request commits before the command.
    schedule({
      3: () => {
        commit(retained.key);
        replaceAssignment();
      },
    });
    expect(await portal().decide(attempt)).toEqual(unknown);
    expect(await portal().decide(attempt)).toEqual(unknown);
  });

  it('answers with the receipt while the same assignment still shows it', async () => {
    const { retained, attempt } = await prepared();
    schedule({ 3: () => commit(retained.key) });
    expect(await portal().decide(attempt)).toEqual({
      ok: true,
      value: {
        status: 'recorded',
        listId,
        recorded: 'rejected',
        current: 'rejected',
        viewer: expect.any(String),
      },
    });
  });

  it('renews into the terminal state without the receipt of an earlier read', async () => {
    const { retained } = await prepared();
    schedule({ 2: () => commit(retained.key), 3: replaceAssignment });
    const first = await portal().review({ mode: 'renew', ...retained });
    expect(first).toMatchObject({
      ok: true,
      value: { status: 'decided', item: { listId, current: 'rejected', own: null } },
    });
    expect(await portal().review({ mode: 'renew', ...retained })).toEqual(first);
  });

  it('answers a peer decision and an own hidden one identically in every operation', async () => {
    const { view, retained, attempt } = await prepared();
    const answers = async (recorder: 'delegate' | 'peer') => {
      reset();
      commit(recorder === 'peer' ? 'another-key' : retained.key, recorder);
      replaceAssignment();
      return {
        list: JSON.stringify(await portal().list({ pendingPage: 1, historyPage: 1 })),
        load: JSON.stringify(await portal().review({ mode: 'load', ...target })),
        prepare: JSON.stringify(
          await portal().review({ mode: 'prepare', ...target, ...reject, view })
        ),
        renew: JSON.stringify(await portal().review({ mode: 'renew', ...retained })),
        decide: JSON.stringify(await portal().decide(attempt)),
        outcome: JSON.stringify(await portal().outcome(retained)),
      };
    };
    const peer = await answers('peer');
    expect(await answers('delegate')).toEqual(peer);
    expect(peer.decide).toBe(JSON.stringify(unknown));
    // The design keeps a peer's terminal state reachable after that answer.
    expect(JSON.parse(peer.renew)).toMatchObject({
      value: { status: 'decided', item: { current: 'rejected' } },
    });
  });
});
