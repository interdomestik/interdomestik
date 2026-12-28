import { ACCOUNT_TAB_MARKER, readAccountTabMarker } from '@/lib/account-tab-browser';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export function useMemberClaimsReturn(
  viewer: string,
  queryKey: QueryKey,
  refetch: () => Promise<unknown>,
  enabled: boolean
) {
  const client = useQueryClient();
  const [concealed, setConcealed] = useState(false);
  const recovery = useRef<'return' | 'account' | null>(null);

  useLayoutEffect(() => {
    if (!enabled) return;
    const filter = { queryKey, exact: true };
    let active = true;
    let revision = 0;
    let visibility = document.visibilityState;
    let waitingForPairedFocus = false;

    async function refresh() {
      const current = ++revision;
      try {
        await client.cancelQueries(filter);
        if (!active || current !== revision) return;
        if (recovery.current === 'account') {
          client.removeQueries({ queryKey: queryKey.slice(0, -1), type: 'inactive' });
        }
        await refetch();
      } finally {
        if (active && current === revision) {
          recovery.current = null;
          setConcealed(false);
        }
      }
    }

    function onReturn() {
      if (recovery.current !== 'account') recovery.current = 'return';
      setConcealed(true);
      void refresh();
    }

    function onFocus() {
      if (document.visibilityState !== 'visible') return;
      visibility = 'visible';
      if (waitingForPairedFocus) {
        waitingForPairedFocus = false;
        return;
      }
      onReturn();
    }

    function onVisibility() {
      const previous = visibility;
      visibility = document.visibilityState;
      if (visibility !== 'visible') {
        waitingForPairedFocus = false;
      } else if (previous !== visibility) {
        waitingForPairedFocus = true;
        onReturn();
      }
    }

    function onBlur() {
      waitingForPairedFocus = false;
    }

    function onStorage(event: StorageEvent) {
      if (
        (event.key !== ACCOUNT_TAB_MARKER && event.key !== null) ||
        readAccountTabMarker() === viewer
      )
        return;
      recovery.current = 'account';
      flushSync(() => setConcealed(true));
      void refresh();
    }

    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibility);
    // A navigation during recovery must also wait for a fresh answer for its own key.
    if (recovery.current) void refresh();

    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [client, enabled, queryKey, refetch, viewer]);

  return concealed;
}
