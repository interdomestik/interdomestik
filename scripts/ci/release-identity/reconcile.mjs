import { encode, endEntry, readEntry, sha256 } from './entry.mjs';
import { fail } from './errors.mjs';
import { publish } from './journal.mjs';

export const refuseReconcile = () => fail('RECONCILIATION_UNAVAILABLE');
const RESULTS = new Set(['at-expand', 'verified-committed']);

async function contractResultOf(begin, item, reconcile) {
  if (begin.entry.action !== 'contract') return { contractResult: null };
  try {
    const contractResult = await reconcile(item);
    return RESULTS.has(contractResult)
      ? { contractResult }
      : { code: 'RECONCILIATION_UNCONCLUDED' };
  } catch (error) {
    const known = error.message === 'RECONCILIATION_UNAVAILABLE';
    return { code: known ? error.message : 'RECONCILIATION_UNCONCLUDED' };
  }
}

// Resolve every unresolved generation named by a fence, under the lock, after the fence has
// claimed its own generation. A contract generation needs its physical result from `reconcile`
// (the existing read-only recover, supplied by the integration). A generation that cannot be
// concluded stays unresolved, and so does the fence. Returns the resolved list or a refusing code.
export async function resolveGenerations({ directory, entries, envelope, io, reconcile, lock }) {
  const resolved = [];
  for (const item of [...envelope.resolves].sort((a, b) => a.generation - b.generation)) {
    const name = `${item.generation}.begin`;
    const begin = readEntry(name, entries.get(name));
    const { contractResult, code } = await contractResultOf(begin, item, reconcile);
    // The reconciliation was awaited: the lock must still be ours before any write below.
    lock.assertAlive();
    if (code !== undefined) return { code };
    let endBytes = entries.get(`${item.generation}.end`);
    if (endBytes === undefined) {
      endBytes = encode(
        endEntry(begin.entry, begin.sha256, {
          outcome: 'abandoned',
          resolvedBy: envelope.generation,
        })
      );
      // The slot is closed once. A conclusion that already exists is a diverged store.
      if (!publish(directory, `${item.generation}.end`, endBytes, io)) fail('STORE_DIVERGED');
    }
    // The resolver binds the exact conclusion it closed.
    resolved.push({ generation: item.generation, contractResult, endSha256: sha256(endBytes) });
  }
  return { resolved };
}
