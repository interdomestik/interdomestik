import assert from 'node:assert/strict';

import { inReleaseTransaction } from '../src/release-journal-ledger';
import { verifyK1ExpandShape } from '../src/release-k1-owner-admission';
import type { ScratchClient } from './pg/scratch-database';

export async function proveK1Catalog(admin: ScratchClient, ledgerCount: number) {
  const catalog = await admin.reserve();
  try {
    // As the release CLI does: inspect with only pg_catalog and pg_temp on the search path, so
    // policy expressions schema-qualify public routines the way the measured pins expect.
    await inReleaseTransaction(catalog, async tx => {
      await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
      await verifyK1ExpandShape(tx, ledgerCount);
    });
    await assert.rejects(
      inReleaseTransaction(catalog, async tx => {
        await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
        await tx`ALTER TABLE public.user_roles DISABLE TRIGGER k1_grants_legacy_close`;
        await verifyK1ExpandShape(tx, ledgerCount);
      }),
      /K1_EXPAND_SCHEMA_DIVERGENT/u
    );
  } finally {
    catalog.release();
  }
}
