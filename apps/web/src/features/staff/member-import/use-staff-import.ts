'use client';

import { useRouter } from '@/i18n/routing';
import { useEffect, useReducer, useRef, type Dispatch } from 'react';
import { perform, readImports } from './staff-import-requests';
import { reduce } from './staff-import-reducer';
import { initialState, type Event, type Proof, type State } from './staff-import-state';

function proofOf({ flow }: State): Proof | null {
  if (flow.at === 'attempt') return flow.proof;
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
  const [state, dispatch] = useReducer(reduce, initialState);
  const { reading, request, sessions } = state;
  const sent = useRef({ reading: 0, request: 0, sessions: 0 });

  useEffect(() => {
    if (!reading || sent.current.reading === reading.id) return;
    sent.current.reading = reading.id;
    const { id, page } = reading;
    void readImports(page).then(answer => dispatch({ type: 'listed', id, answer }));
  }, [reading]);

  useEffect(() => {
    if (!request || sent.current.request === request.id) return;
    sent.current.request = request.id;
    void perform(request).then(done => dispatch({ type: 'answered', id: request.id, ...done }));
  }, [request]);

  useEffect(() => {
    if (sent.current.sessions === sessions) return;
    sent.current.sessions = sessions;
    // The navigation and the account menu still show the earlier session.
    router.refresh();
  }, [router, sessions]);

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
