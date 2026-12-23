'use client';

import { useMemberImportSession } from '@/components/membership/member-import-session';
import { useRouter } from '@/i18n/routing';
import { useEffect, useReducer, useRef, type Dispatch } from 'react';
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
  const [state, dispatch] = useReducer(reduce, changed, rules.begin);
  const { reading, request, sessions } = state;
  const sent = useRef({ reading: 0, request: 0, sessions: 0 });

  useEffect(() => {
    if (!reading || sent.current.reading === reading.id) return;
    sent.current.reading = reading.id;
    const { id, pages } = reading;
    void readLists(pages).then(answer => dispatch({ type: 'listed', id, answer }));
  }, [reading]);

  useEffect(() => {
    if (!request || sent.current.request === request.id) return;
    sent.current.request = request.id;
    const { id } = request;
    void perform(request).then(answer => dispatch({ type: 'answered', id, answer }));
  }, [request]);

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
