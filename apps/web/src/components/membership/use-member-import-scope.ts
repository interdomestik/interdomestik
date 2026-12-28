import { useAccountTabScope } from '@/components/shell/account-tab-scope';
import { useCallback, useLayoutEffect, useRef } from 'react';

/** Only the import screens need to recover a failed check while their content is visible. */
export function useMemberImportAccountRetry() {
  const retryCheck = useAccountTabScope()?.retryCheck ?? null;
  useLayoutEffect(() => {
    if (!retryCheck) return;
    window.addEventListener('online', retryCheck);
    return () => window.removeEventListener('online', retryCheck);
  }, [retryCheck]);
  return retryCheck;
}

type ScreenScope = Readonly<{
  viewer: string | null;
  epochNo: number;
  listNo: number;
  reading: object | null;
  request: Readonly<{ after: number }> | null;
}>;

/** Binds each operation to the committed screen and its current account and assignment. */
export function useMemberImportScope(state: ScreenScope) {
  const account = useAccountTabScope();
  const mount = useRef<AbortSignal | null>(null);
  const current = useRef<ScreenScope | null>(null);
  const afterCheck = useRef<(() => void)[]>([]);
  const onChecked = account?.onChecked;
  useLayoutEffect(() => {
    const opening = new AbortController();
    mount.current = opening.signal;
    const unsubscribe = onChecked?.(sameViewer => {
      const waiting = afterCheck.current.splice(0);
      if (sameViewer) waiting.forEach(deliver => deliver());
      else opening.abort();
    });
    return () => {
      opening.abort();
      afterCheck.current.length = 0;
      unsubscribe?.();
    };
  }, [onChecked]);
  useLayoutEffect(() => {
    current.current = state;
  }, [state]);

  const accountAllows = account?.canSend;
  const invalidateRequest = useCallback(() => {
    const live = current.current;
    if (live?.request) current.current = { ...live, request: null };
  }, []);
  const bind = useCallback(() => {
    const opening = mount.current;
    const scope = current.current;
    const mounted = () => opening !== null && !opening.aborted;
    const sameViewer = () =>
      mounted() && scope !== null && current.current?.viewer === scope.viewer;
    const mayReceive = () => sameViewer() && accountAllows?.() === true;
    function receive(deliver: () => void) {
      if (!sameViewer()) return;
      if (mayReceive()) deliver();
      // Hold an already-sent answer until the guard confirms this account.
      else
        afterCheck.current.push(() => {
          if (mayReceive()) deliver();
        });
    }
    const currentRead = () => mounted() && current.current?.reading === scope?.reading;
    const maySend = () =>
      mayReceive() &&
      current.current?.epochNo === scope?.epochNo &&
      current.current?.request === scope?.request &&
      current.current?.listNo === scope?.request?.after;
    return { mounted, mayReceive, receive, currentRead, maySend };
  }, [accountAllows]);

  return { ready: account?.ready === true, bind, invalidateRequest };
}
