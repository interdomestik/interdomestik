'use client';

import { hold, recall } from '@/components/membership/member-import-sealed';
import { useMemberImportSession } from '@/components/membership/member-import-session';
import { useMemberImportScope } from '@/components/membership/use-member-import-scope';
import { useRouter } from '@/i18n/routing';
import { useEffect, useReducer, useRef, type Dispatch } from 'react';
import type { Original, Target } from './review-contract';
import { reduce } from './review-reducer';
import { perform, readLists } from './review-requests';
import { rules, type Event, type Permit, type State } from './review-state';

function permitOf({ flow, owed }: State): Permit | null {
  if (owed) return owed.proof;
  return flow.at === 'detail' ? flow.view : null;
}

/**
 * Sends the one read and the one request the reducer asks for, each once, and reports the answers.
 * It decides nothing: which answer still counts is decided by its number in the reducer.
 */
export function useReview(): readonly [State, Dispatch<Event>] {
  const router = useRouter();
  const { changed, report } = useMemberImportSession();
  const [state, dispatch] = useReducer(
    reduce,
    { changed, held: recall<Original, Target>('review') },
    rules.begin
  );
  const { reading, request, sessions, viewer, owed } = state;
  const { ready, bind, invalidateRequest } = useMemberImportScope(state);
  const sent = useRef({ reading: 0, request: 0, sessions: 0 });

  useEffect(() => {
    if (request?.kind !== 'write') hold('review', viewer, rules.heldOf({ viewer, owed }));
  }, [viewer, owed, request?.kind]);

  useEffect(() => {
    if (!ready || !reading) return;
    const scope = bind();
    const { id, pages } = reading;
    const read = () => {
      if (!scope.currentRead() || !scope.mayReceive() || sent.current.reading === id) return;
      sent.current.reading = id;
      void readLists(pages).then(answer =>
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
      if (request.kind === 'write') hold('review', viewer, rules.heldOf({ viewer, owed }));
      return true;
    };
    void perform(request, beforeSend).then(answer => {
      if (!scope.mounted()) return;
      // A prepared decision would dispatch a new write. Confirmation cannot be deferred.
      if (!answer || (request.kind === 'prepare' && !scope.mayReceive())) {
        dispatch({ type: 'interrupted', id, unsent: answer === null });
        return;
      }
      scope.receive(() => dispatch({ type: 'answered', id, answer }));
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

  const permit = permitOf(state);
  useEffect(() => {
    if (!permit) return;
    const timer = setTimeout(
      () => dispatch({ type: 'expired', token: permit.token }),
      Math.max(0, permit.expiresAt - Date.now())
    );
    return () => clearTimeout(timer);
  }, [permit]);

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
