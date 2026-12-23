'use client';

import { hold, recall } from '@/components/membership/member-import-sealed';
import { useMemberImportSession } from '@/components/membership/member-import-session';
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
  const sent = useRef({ reading: 0, request: 0, sessions: 0 });

  // Before the request leaves: from then on the tab remembers it, also when this screen is gone.
  useEffect(() => {
    hold('staff', viewer, rules.heldOf({ viewer, owed }));
  }, [viewer, owed]);

  useEffect(() => {
    if (!reading || sent.current.reading === reading.id) return;
    sent.current.reading = reading.id;
    const { id, pages } = reading;
    void readImports(pages).then(answer => dispatch({ type: 'listed', id, answer }));
  }, [reading]);

  useEffect(() => {
    if (!request || sent.current.request === request.id) return;
    sent.current.request = request.id;
    void perform(request).then(done => dispatch({ type: 'answered', id: request.id, ...done }));
  }, [request]);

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

  const opened = useRef(false);
  useEffect(() => {
    // The router can hide a screen and show it again as it was. That is a return like any other.
    if (opened.current) dispatch({ type: 'resume' });
    opened.current = true;
    const resume = () => {
      if (document.visibilityState === 'visible') dispatch({ type: 'resume' });
    };
    document.addEventListener('visibilitychange', resume);
    globalThis.addEventListener('focus', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      globalThis.removeEventListener('focus', resume);
    };
  }, []);

  return [state, dispatch];
}
