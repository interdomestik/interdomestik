import type { TenantTransaction } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

import { recordSaleWithBuyerLock, type RecordSaleResult } from './record-sale';
import type { SaleActor } from './sale-authority';

const activeSaleTransactions = new WeakSet<TenantTransaction>();

export async function recordSaleInTx(
  tx: TenantTransaction,
  authority: TenantAuthority,
  input: unknown,
  actor: SaleActor
): Promise<RecordSaleResult> {
  if (activeSaleTransactions.has(tx)) return { ok: false, code: 'invalid' } as const;
  activeSaleTransactions.add(tx);
  try {
    return await recordSaleWithBuyerLock(tx, authority, input, actor, 'share');
  } finally {
    activeSaleTransactions.delete(tx);
  }
}
