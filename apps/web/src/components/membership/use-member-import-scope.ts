import { useAccountTabScope } from '@/components/shell/account-tab-scope';
import { useCallback, useLayoutEffect, useRef } from 'react';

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
  useLayoutEffect(() => {
    const opening = new AbortController();
    mount.current = opening.signal;
    return () => opening.abort();
  }, []);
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
    const mayReceive = () =>
      mounted() &&
      scope !== null &&
      current.current?.viewer === scope.viewer &&
      accountAllows?.() === true;
    const currentRead = () => mounted() && current.current?.reading === scope?.reading;
    const maySend = () =>
      mayReceive() &&
      current.current?.epochNo === scope?.epochNo &&
      current.current?.request === scope?.request &&
      current.current?.listNo === scope?.request?.after;
    return { mounted, mayReceive, currentRead, maySend };
  }, [accountAllows]);

  return { ready: account?.ready === true, bind, invalidateRequest };
}
