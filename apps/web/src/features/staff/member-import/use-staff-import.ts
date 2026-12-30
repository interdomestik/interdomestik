'use client';

import { readWithinImportDeadline } from '@/components/membership/member-import-ask';
import { hold, recall } from '@/components/membership/member-import-sealed';
import { useMemberImportSession } from '@/components/membership/member-import-session';
import {
  gatedImportPress,
  useMemberImportAct,
} from '@/components/membership/use-member-import-act';
import {
  useMemberImportList,
  useMemberImportScope,
} from '@/components/membership/use-member-import-scope';
import { useRouter } from '@/i18n/routing';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { ListAnswer, Original } from './staff-import-contract';
import { copyImportFile, perform, readImports } from './staff-import-requests';
import { reduce } from './staff-import-reducer';
import { rules, type Event, type Proof, type State } from './staff-import-state';

const ENDED = { type: 'ended' } as const;
async function prepare(event: Event, signal: AbortSignal): Promise<Event | null> {
  if (event.type !== 'check') return event;
  const copy = await readWithinImportDeadline(signal, () => copyImportFile(event.of));
  return copy === undefined ? null : { ...event, copy };
}

function proofOf({ flow, owed }: State): Proof | null {
  if (owed) return owed.proof;
  return flow.at === 'checked'
    ? { token: flow.ready.proof, expiresAt: flow.ready.expiresAt }
    : null;
}

export function useStaffImport(expected: string) {
  const router = useRouter();
  const { changed, report } = useMemberImportSession();
  const [state, dispatch] = useReducer(
    reduce,
    { changed, held: recall<Original, null>('staff') },
    rules.begin
  );
  const { reading, request, sessions, viewer, owed } = state;
  const scope = useMemberImportScope(state, expected);
  const { bind, current } = scope;
  const gated = useCallback(
    (event: Event) =>
      gatedImportPress(event, current.current.owed) ||
      event.type === 'check' ||
      event.type === 'submit',
    [current]
  );
  const gate = useMemberImportAct(scope, dispatch, gated, prepare, ENDED);
  const { act, takeTicket } = gate;
  const sent = useRef({ request: 0, sessions: 0 });

  useLayoutEffect(() => {
    if (request?.kind !== 'write') hold('staff', viewer, rules.heldOf({ viewer, owed }));
  }, [viewer, owed, request?.kind]);

  const listed = useCallback(
    (id: number, answer: ListAnswer) => dispatch({ type: 'listed', id, answer }),
    []
  );
  useMemberImportList({ reading, bind, gate, read: readImports, listed });

  useLayoutEffect(() => {
    if (!request || sent.current.request === request.id) return;
    const { id } = request;
    sent.current.request = id;
    const opening = bind();
    if (!takeTicket()) {
      if (opening.alive()) dispatch({ type: 'interrupted', id, unsent: true });
      return;
    }
    if (request.kind === 'write') hold('staff', viewer, rules.heldOf({ viewer, owed }));
    void perform(request).then(answer => {
      if (opening.receiving()) flushSync(() => dispatch({ type: 'answered', id, answer }));
    });
  }, [request, bind, viewer, owed, takeTicket]);

  useEffect(() => {
    if (sent.current.sessions === sessions) return;
    sent.current.sessions = sessions;
    report();
    router.refresh();
  }, [report, router, sessions]);

  const { token, expiresAt } = proofOf(state) ?? {};
  useEffect(() => {
    if (token === undefined || expiresAt === undefined) return;
    const timer = setTimeout(
      () => {
        const present = proofOf(current.current);
        if (present?.token === token && present.expiresAt === expiresAt) {
          flushSync(() => act({ type: 'expired', token }));
        }
      },
      Math.max(0, expiresAt - Date.now())
    );
    return () => clearTimeout(timer);
  }, [act, current, token, expiresAt]);

  return { state, ...gate };
}
