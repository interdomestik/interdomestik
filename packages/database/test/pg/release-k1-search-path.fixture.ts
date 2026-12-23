import assert from 'node:assert/strict';

import { k1Routines } from '../../src/release-k1-pins';
import type { ReleaseSql } from '../../src/release-sponsor-checkpoint';
import { runSequentially } from '../in-order';

type InCli = (work: (tx: ReleaseSql) => Promise<unknown>) => Promise<unknown>;
const paths = { before: 'pg_catalog', after: 'pg_catalog, pg_temp' } as const;
const mismatch = /PUBLIC_FOREIGN_OWNER_DEFINITION_MISMATCH/u;

/**
 * 0129 lists pg_temp last in every 0126 routine. Each routine has one definition before 0129 and
 * one after it: the other side's search path on any single routine, a mixed state, is refused.
 */
export async function proveK1SearchPaths(
  inCli: InCli,
  observe: (tx: ReleaseSql) => Promise<unknown>,
  ledger: 'before' | 'after'
) {
  const other = paths[ledger === 'before' ? 'after' : 'before'];
  await runSequentially(k1Routines, async ({ signature }) => {
    await assert.rejects(
      inCli(async tx => {
        const [routine] = await tx<{ current: boolean }[]>`SELECT
          ${'search_path=' + paths[ledger]} = ANY (proconfig) AS current
          FROM pg_proc WHERE oid = ${signature}::regprocedure`;
        assert.equal(routine?.current, true, signature);
        await tx.unsafe(`ALTER FUNCTION ${signature} SET search_path = ${other}`);
        await observe(tx);
      }),
      mismatch,
      signature
    );
  });
}
