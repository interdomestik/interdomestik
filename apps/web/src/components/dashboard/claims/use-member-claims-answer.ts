import {
  ACCOUNT_TAB_LEAVING_ATTRIBUTE,
  isAccountTabLeaving,
  readAccountTabMarker,
} from '@/lib/account-tab-browser';
import { fetchClaims, MemberClaimsViewerMismatch, type ClaimsListResponse } from '@/lib/api/claims';
import { useLayoutEffect, useReducer, useRef } from 'react';
import { flushSync } from 'react-dom';
import { ACCOUNT_TAB_CONCEALMENT, listenForMemberClaimsMoments } from './member-claims-moments';

type AnswerState = { epoch: number } & (
  | { kind: 'loading' | 'retrying' }
  | { kind: 'answer'; answer: ClaimsListResponse }
  | { kind: 'failed'; viewerRejected?: true }
);
type StartingKind = 'loading' | 'retrying';
type Result = { answer: ClaimsListResponse } | { error: unknown };
type Request = { epoch: number; controller: AbortController; marker: string | null };

const RETRY_DELAYS_MS = [1000, 2000];

function reduceAnswer(state: AnswerState, next: AnswerState): AnswerState {
  return next.epoch >= state.epoch ? next : state;
}

function blockedByGuard() {
  return document.body.hasAttribute(ACCOUNT_TAB_CONCEALMENT) || isAccountTabLeaving();
}

export function useMemberClaimsAnswer(
  viewer: string,
  address: string,
  renderId: string,
  locale: string
) {
  const [state, dispatch] = useReducer(reduceAnswer, { epoch: 0, kind: 'loading' });
  const epoch = useRef(0);
  const retryNow = useRef<() => void>(null);

  useLayoutEffect(() => {
    const params = new URLSearchParams(address);
    const requestedPage = Number(params.get('page'));
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
    let controller: AbortController | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let suspension: 'signed-out' | 'pagehide' | 'navigation' | undefined;
    let rejected = false;

    function clear(kind: StartingKind, immediate: boolean) {
      const nextEpoch = ++epoch.current;
      controller?.abort();
      clearTimeout(retryTimer);
      const update = () => dispatch({ epoch: nextEpoch, kind });
      if (immediate) flushSync(update);
      else update();
      return nextEpoch;
    }

    function mayRead(momentEpoch: number) {
      return momentEpoch === epoch.current && !suspension && !rejected && !blockedByGuard();
    }

    function settle(request: Request, attempt: number, result: Result) {
      if (!mayRead(request.epoch) || request.controller.signal.aborted) return;
      if (readAccountTabMarker() !== request.marker) {
        moment();
        return;
      }
      if ('answer' in result) {
        dispatch({ epoch: request.epoch, kind: 'answer', answer: result.answer });
        return;
      }
      if (result.error instanceof MemberClaimsViewerMismatch) {
        rejected = true;
        flushSync(() => dispatch({ epoch: request.epoch, kind: 'failed', viewerRejected: true }));
        globalThis.location.replace(`/${locale}/member`);
        return;
      }
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined) dispatch({ epoch: request.epoch, kind: 'failed' });
      else retryTimer = setTimeout(() => void read(request, attempt + 1), delay);
    }

    async function read(request: Request, attempt: number) {
      if (!mayRead(request.epoch)) return;
      let result: Result;
      try {
        const answer = await fetchClaims({
          scope: 'member',
          memberView: true,
          viewer,
          status: params.get('status') || undefined,
          search: params.get('search') || undefined,
          page,
          perPage: 10,
          signal: request.controller.signal,
        });
        result = { answer };
      } catch (error) {
        result = { error };
      }
      settle(request, attempt, result);
    }

    function begin(momentEpoch: number) {
      if (!mayRead(momentEpoch)) return;
      controller = new AbortController();
      void read({ epoch: momentEpoch, controller, marker: readAccountTabMarker() }, 0);
    }

    function moment(kind: StartingKind = 'loading') {
      if (rejected) return;
      begin(clear(kind, true));
    }

    function hold(reason: typeof suspension) {
      if (rejected) return;
      suspension = reason;
      clear('loading', true);
    }

    function restore() {
      if (rejected) return;
      suspension = undefined;
      // The guard also handles pageshow and may conceal in this same task.
      const restored = clear('loading', true);
      queueMicrotask(() => begin(restored));
    }

    function popstate() {
      if (suspension === 'navigation') suspension = undefined;
      moment();
    }

    const stopListening = listenForMemberClaimsMoments({
      refresh: () => moment(),
      restore,
      popstate,
      signOut: () => hold('signed-out'),
      suspend: () => {
        if (suspension !== 'signed-out') hold('pagehide');
      },
      navigate: () => {
        if (!suspension || suspension === 'navigation') hold('navigation');
      },
    });
    const guard = new MutationObserver(() => {
      if (rejected) return;
      if (blockedByGuard()) clear('loading', true);
      else moment();
    });
    guard.observe(document.body, { attributes: true, attributeFilter: [ACCOUNT_TAB_CONCEALMENT] });
    guard.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [ACCOUNT_TAB_LEAVING_ATTRIBUTE],
    });

    retryNow.current = () => moment('retrying');
    const first = clear('loading', false);
    // Parent layout effects publish guard concealment in this same commit.
    queueMicrotask(() => begin(first));
    return () => {
      stopListening();
      guard.disconnect();
      retryNow.current = null;
      clear('loading', false);
    };
  }, [viewer, address, renderId, locale]);

  return {
    state,
    retry: () => {
      if (state.kind === 'failed' && !state.viewerRejected) retryNow.current?.();
    },
  };
}
