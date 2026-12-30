import { isAccountTabLeaving } from '@/lib/account-tab-browser';
import { flushSync } from 'react-dom';
import { LOST } from './member-import-answers';
import type { Listed } from './member-import-rules-types';
import type { useMemberImportAct } from './use-member-import-act';
import { useCallback, useLayoutEffect, useRef } from 'react';

type ScreenScope = Readonly<{
  reading: object | null;
  request: object | null;
}>;

/** Identifies committed work and ends the opening when Activity hides it. */
export function useMemberImportScope<State extends ScreenScope>(state: State, expected: string) {
  const identity = useRef(expected);
  const mount = useRef<AbortController | null>(null);
  const current = useRef(state);
  useLayoutEffect(() => {
    const opening = new AbortController();
    mount.current = opening;
    return () => opening.abort();
  }, []);
  useLayoutEffect(() => {
    current.current = state;
  }, [state]);

  const bind = useCallback(() => {
    const opening = mount.current;
    const scope = current.current;
    const alive = () => opening !== null && !opening.signal.aborted;
    return {
      expected: identity.current,
      signal: opening?.signal,
      alive,
      receiving: () => alive() && !isAccountTabLeaving(),
      currentRead: () => alive() && current.current.reading === scope.reading,
      currentRequest: () => alive() && current.current.request === scope.request,
    };
  }, []);
  const end = useCallback(() => mount.current?.abort(), []);
  return { bind, current, end };
}

type Read<Pages> = Readonly<{ id: number; pages: Pages }>;
type ReadGate = Pick<ReturnType<typeof useMemberImportAct>, 'confirm' | 'takeTicket'>;

/** A list read from a confirmed press sends in its commit. Other reads confirm for themselves. */
export function useMemberImportList<Pages, Lists>({
  reading,
  bind,
  gate: { confirm, takeTicket },
  read,
  listed,
}: Readonly<{
  reading: Read<Pages> | null;
  bind: ReturnType<typeof useMemberImportScope>['bind'];
  gate: ReadGate;
  read: (pages: Pages) => Promise<Listed<Lists>>;
  listed: (id: number, answer: Listed<Lists>) => void;
}>) {
  const sent = useRef(0);
  useLayoutEffect(() => {
    if (!reading || sent.current === reading.id) return;
    const { id, pages } = reading;
    const scope = bind();
    const deliver = (answer: Listed<Lists>) => {
      if (scope.currentRead() && scope.receiving()) flushSync(() => listed(id, answer));
    };
    const send = () => {
      void read(pages).then(deliver);
    };
    if (takeTicket()) {
      sent.current = id;
      send();
    } else {
      queueMicrotask(() => {
        if (!scope.currentRead() || sent.current === id) return;
        sent.current = id;
        confirm(scope.currentRead, send, () => flushSync(() => listed(id, LOST)));
      });
    }
  }, [reading, bind, confirm, takeTicket, read, listed]);
}
