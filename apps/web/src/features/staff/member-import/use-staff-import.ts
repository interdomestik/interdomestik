'use client';

import { hold, recall } from '@/components/membership/member-import-sealed';
import { useMemberImportSession } from '@/components/membership/member-import-session';
import { useMemberImportScope } from '@/components/membership/use-member-import-scope';
import { useRouter } from '@/i18n/routing';
import { useEffect, useReducer, useRef, type Dispatch } from 'react';
import type { Original } from './staff-import-contract';
import { perform, readImports } from './staff-import-requests';
import { reduce } from './staff-import-reducer';
import { rules, type Event, type Proof, type State } from './staff-import-state';

function proofOf({ flow, owed }: State): Proof | null {
  if (owed) return owed.proof;
  return flow.at === 'checked'
    ? { token: flow.ready.proof, expiresAt: flow.ready.expiresAt }
    : null;
}

/**
 * Sends the one read and the one request the reducer asks for, each once, and reports the answers.
 * It decides nothing: which answer still counts is decided by its number in the reducer.
 */
export function useStaffImport(): readonly [State, Dispatch<Event>] {
  const router = useRouter();
  const { changed, report } = useMemberImportSession();
  const [state, dispatch] = useReducer(
    reduce,
    { changed, held: recall<Original, null>('staff') },
    rules.begin
  );
  const { reading, request, sessions, viewer, owed } = state;
  const { ready, bind, invalidateRequest } = useMemberImportScope(state);
  const sent = useRef({ reading: 0, request: 0, sessions: 0 });

  useEffect(() => {
    if (request?.kind !== 'write') hold('staff', viewer, rules.heldOf({ viewer, owed }));
  }, [viewer, owed, request?.kind]);

  useEffect(() => {
    if (!ready || !reading) return;
    const scope = bind();
    const { id, pages } = reading;
    const read = () => {
      if (!scope.currentRead() || !scope.mayReceive() || sent.current.reading === id) return;
      sent.current.reading = id;
      void readImports(pages).then(answer =>
        scope.receive(() => {
          if (!scope.currentRead()) return;
          // Invalidate sends before React commits this list. The reducer orders answers itself.
          invalidateRequest();
          dispatch({ type: 'listed', id, answer });
        })
      );
    };
    // Strict Mode can replay the opening effects before the initial read starts.
    if (id === 1) queueMicrotask(read);
    else read();
  }, [reading, ready, bind, invalidateRequest]);

  useEffect(() => {
    if (!request || sent.current.request === request.id) return;
    const { id } = request;
    sent.current.request = id;
    const scope = bind();
    const beforeSend = () => {
      if (!scope.maySend()) return false;
      // Keep the original for recovery once the write is about to leave this screen.
      if (request.kind === 'write') hold('staff', viewer, rules.heldOf({ viewer, owed }));
      return true;
    };
    void perform(request, beforeSend).then(done => {
      if (done) scope.receive(() => dispatch({ type: 'answered', id, ...done }));
      else if (scope.mounted()) dispatch({ type: 'interrupted', id, unsent: true });
    });
  }, [request, bind, viewer, owed]);

  useEffect(() => {
    if (sent.current.sessions === sessions) return;
    sent.current.sessions = sessions;
    // The navigation and the account menu still show the earlier session. For another person the
    // page also replaces this screen, and the note has to outlive it.
    report();
    router.refresh();
  }, [report, router, sessions]);

  const { token, expiresAt } = proofOf(state) ?? {};
  useEffect(() => {
    if (token === undefined || expiresAt === undefined) return;
    const timer = setTimeout(
      () => dispatch({ type: 'expired', token }),
      Math.max(0, expiresAt - Date.now())
    );
    return () => clearTimeout(timer);
  }, [token, expiresAt]);

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState !== 'visible') return;
      invalidateRequest();
      dispatch({ type: 'resume' });
    };
    document.addEventListener('visibilitychange', resume);
    globalThis.addEventListener('focus', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      globalThis.removeEventListener('focus', resume);
    };
  }, [invalidateRequest]);

  return [state, dispatch];
}
