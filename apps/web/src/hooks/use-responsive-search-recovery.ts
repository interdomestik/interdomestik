'use client';

import { useEffect } from 'react';
import type { SearchOwnership } from './responsive-search-ownership';
import type { SearchPendingKind } from './responsive-search-policy';

type RecoveryInput = Readonly<{
  draft: string;
  ownership: SearchOwnership;
  pendingEpoch: number;
  pendingKind: SearchPendingKind | null;
  pendingTimeoutMs: number;
  updatePendingKind: (next: SearchPendingKind | null) => void;
}>;

/** Recovery releases feedback that is truly stuck, never a newer owner's. */
export function useResponsiveSearchRecovery({
  draft,
  ownership,
  pendingEpoch,
  pendingKind,
  pendingTimeoutMs,
  updatePendingKind,
}: RecoveryInput): void {
  // The draft restarts the wait: a user who still types is not stuck.
  useEffect(() => {
    if (!pendingKind) {
      return undefined;
    }

    const owner = pendingEpoch;
    const timeout = globalThis.setTimeout(() => {
      if (ownership.owner() !== owner) {
        return;
      }

      updatePendingKind(null);
    }, pendingTimeoutMs);

    return () => globalThis.clearTimeout(timeout);
  }, [draft, ownership, pendingEpoch, pendingKind, pendingTimeoutMs, updatePendingKind]);
}
