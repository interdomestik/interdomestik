'use client';

import { LOST } from '@/components/membership/member-import-answers';
import { hold, recall } from '@/components/membership/member-import-sealed';
import { useMemberImportSession } from '@/components/membership/member-import-session';
import {
  gatedImportPress,
  useMemberImportAct,
  type ImportAct,
} from '@/components/membership/use-member-import-act';
import {
  useMemberImportList,
  useMemberImportScope,
} from '@/components/membership/use-member-import-scope';
import { useRouter } from '@/i18n/routing';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
} from 'react';
import { flushSync } from 'react-dom';
import type { ListAnswer, Original, ReviewAnswer, Target } from './review-contract';
import { perform, readLists } from './review-requests';
import { reduce } from './review-reducer';
import { rules, type Event, type Permit, type State } from './review-state';

const ENDED = { type: 'ended' } as const;
const REVIEW_PRESSES = new Set(['open', 'reload', 'confirm', 'reconfirm']);
const prepare = (event: Event) => event;

function permitOf({ flow, owed }: State): Permit | null {
  if (owed) return owed.proof;
  return flow.at === 'detail' ? flow.view : null;
}

type DecisionGate = Pick<ReturnType<typeof useMemberImportAct<Event>>, 'confirm' | 'commit'>;

function usePreparedQuestion({ confirm, commit }: DecisionGate, dispatch: Dispatch<Event>) {
  const waiting = useRef<{ id: number; stop: AbortController } | null>(null);
  const [waitingId, setWaitingId] = useState<number | null>(null);

  const clear = useCallback(() => {
    const question = waiting.current;
    waiting.current = null;
    setWaitingId(null);
    return question;
  }, []);

  const cancel = useCallback(() => {
    const question = clear();
    if (!question) return;
    question.stop.abort();
    dispatch({ type: 'answered', id: question.id, answer: LOST });
  }, [clear, dispatch]);

  const ask = useCallback(
    (id: number, answer: ReviewAnswer, currentRequest: () => boolean) => {
      if (!currentRequest()) return;
      const stop = new AbortController();
      waiting.current = { id, stop };
      setWaitingId(id);
      confirm(
        currentRequest,
        () => {
          clear();
          commit({ type: 'answered', id, answer });
        },
        () => flushSync(cancel),
        stop.signal
      );
    },
    [cancel, clear, commit, confirm]
  );
  return { ask, cancel, waitingId };
}

function endsPreparedQuestion(event: Parameters<ImportAct<Event>>[0]) {
  if (typeof event !== 'object') return false;
  return (
    event.type === 'dismiss' ||
    event.type === 'expired' ||
    (event.type === 'leave' && !event.confirmed)
  );
}

export function useReview(expected: string) {
  const router = useRouter();
  const { changed, report } = useMemberImportSession();
  const [state, dispatch] = useReducer(
    reduce,
    { changed, held: recall<Original, Target>('review') },
    rules.begin
  );
  const { reading, request, sessions, viewer, owed } = state;
  const scope = useMemberImportScope(state, expected);
  const { bind, current } = scope;
  const gated = useCallback(
    (event: Event) =>
      gatedImportPress(event, current.current.owed) || REVIEW_PRESSES.has(event.type),
    [current]
  );
  const gate = useMemberImportAct(scope, dispatch, gated, prepare, ENDED);
  const { act: actOnGate, confirm, takeTicket } = gate;
  const { ask: askPrepared, cancel, waitingId } = usePreparedQuestion(gate, dispatch);
  const act = useCallback<ImportAct<Event>>(
    event => {
      if (endsPreparedQuestion(event)) cancel();
      actOnGate(event);
    },
    [actOnGate, cancel]
  );
  const sent = useRef({ request: 0, sessions: 0 });

  useLayoutEffect(() => {
    if (request?.kind !== 'write') hold('review', viewer, rules.heldOf({ viewer, owed }));
  }, [viewer, owed, request?.kind]);

  const listed = useCallback(
    (id: number, answer: ListAnswer) => dispatch({ type: 'listed', id, answer }),
    []
  );
  useMemberImportList({ reading, bind, gate, read: readLists, listed });

  useLayoutEffect(() => {
    if (!request || sent.current.request === request.id) return;
    const { id, kind } = request;
    sent.current.request = id;
    const opening = bind();
    const deliver = (answer: ReviewAnswer) => {
      if (opening.receiving()) flushSync(() => dispatch({ type: 'answered', id, answer }));
    };
    const send = () => {
      if (kind === 'write') hold('review', viewer, rules.heldOf({ viewer, owed }));
      void perform(request).then(answer => {
        if (kind !== 'prepare' || answer.status !== 'ready') {
          deliver(answer);
          return;
        }
        const { flow } = current.current;
        if (flow.at === 'detail' && flow.view) askPrepared(id, answer, opening.currentRequest);
        else deliver(LOST);
      });
    };
    if (takeTicket()) send();
    else if (kind === 'load') {
      confirm(opening.currentRequest, send, () =>
        flushSync(() => dispatch({ type: 'answered', id, answer: LOST }))
      );
    } else if (opening.alive()) dispatch({ type: 'interrupted', id, unsent: true });
  }, [request, bind, current, viewer, owed, confirm, askPrepared, takeTicket]);

  useEffect(() => {
    if (sent.current.sessions === sessions) return;
    sent.current.sessions = sessions;
    report();
    router.refresh();
  }, [report, router, sessions]);

  const permit = permitOf(state);
  useEffect(() => {
    if (!permit) return;
    const timer = setTimeout(
      () => {
        if (permitOf(current.current) === permit) {
          flushSync(() => act({ type: 'expired', token: permit.token }));
        }
      },
      Math.max(0, permit.expiresAt - Date.now())
    );
    return () => clearTimeout(timer);
  }, [act, current, permit]);

  return { state, ...gate, act, checkingDecision: request?.id === waitingId };
}
