import { useCallback, useRef, useState, type Dispatch } from 'react';
import { flushSync } from 'react-dom';
import { isAccountTabLeaving } from '@/lib/account-tab-browser';
import { askSamePerson, type AccountAnswer } from './member-import-ask';
import type { useMemberImportScope } from './use-member-import-scope';

type Scope = Pick<ReturnType<typeof useMemberImportScope>, 'bind' | 'end'>;

export const CANCEL_IMPORT_ASK = Symbol('cancel import ask');
type DeferredPress<Event> = () => Event | null;
type ImportIntent<Event> = Event | DeferredPress<Event> | typeof CANCEL_IMPORT_ASK;
export type ImportAct<Event> = (event: ImportIntent<Event>) => void;

export function useMemberImportAct<Event extends { type: string }>(
  scope: Scope,
  dispatch: Dispatch<Event>,
  gated: (event: Event) => boolean,
  prepare: (event: Event, signal: AbortSignal) => Event | null | Promise<Event | null>,
  ended: Event
) {
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState(false);
  const [over, setOver] = useState(false);
  const press = useRef<AbortController | null>(null);
  const ticket = useRef(false);
  const lane = useRef(Promise.resolve());
  const { bind, end } = scope;

  const ask = useCallback(
    (valid: () => boolean, deliver: (answer: AccountAnswer) => void, cancel?: AbortSignal) => {
      const { expected, signal, alive } = bind();
      if (!signal) return;
      const question = lane.current.then(() =>
        askSamePerson({
          expected,
          signal: cancel ? AbortSignal.any([signal, cancel]) : signal,
          alive: () => alive() && valid(),
        })
      );
      lane.current = question.then(
        () => undefined,
        () => undefined
      );
      void question.then(
        answer => {
          if (!alive() || !valid() || cancel?.aborted) return;
          deliver(isAccountTabLeaving() ? 'unconfirmed' : answer);
        },
        () => {
          if (alive() && valid() && !cancel?.aborted) deliver('unconfirmed');
        }
      );
    },
    [bind]
  );

  const commit = useCallback(
    (event: Event) => {
      ticket.current = true;
      try {
        flushSync(() => dispatch(event));
      } finally {
        ticket.current = false;
      }
    },
    [dispatch]
  );

  const takeTicket = useCallback(() => {
    const confirmed = ticket.current;
    ticket.current = false;
    return confirmed;
  }, []);

  const finish = useCallback(() => {
    end();
    flushSync(() => {
      setAsking(false);
      setNotice(false);
      setOver(true);
      dispatch(ended);
    });
  }, [dispatch, end, ended]);

  const confirm = useCallback(
    (valid: () => boolean, send: () => void, lost: () => void, cancel?: AbortSignal) => {
      ask(
        valid,
        answer => {
          if (answer === 'same') send();
          if (answer === 'unconfirmed') lost();
          if (answer === 'other') finish();
        },
        cancel
      );
    },
    [ask, finish]
  );

  const start = useCallback(
    async (
      event: Event | DeferredPress<Event>,
      controller: AbortController,
      opening: AbortSignal
    ) => {
      const signal = AbortSignal.any([opening, controller.signal]);
      const prepared = typeof event === 'function' ? event : await prepare(event, signal);
      if (signal.aborted) return;
      if (prepared === null) {
        press.current = null;
        controller.abort();
        setAsking(false);
        setNotice(true);
        return;
      }
      ask(
        () => true,
        answer => {
          if (press.current !== controller || signal.aborted) return;
          press.current = null;
          controller.abort();
          setAsking(false);
          if (answer === 'same') {
            const present = typeof prepared === 'function' ? prepared() : prepared;
            if (present) commit(present);
          }
          if (answer === 'unconfirmed') setNotice(true);
          if (answer === 'other') finish();
        },
        controller.signal
      );
    },
    [ask, commit, finish, prepare]
  );

  const act = useCallback<ImportAct<Event>>(
    (event: ImportIntent<Event>) => {
      const { alive, signal } = bind();
      if (!signal || !alive()) return;
      setNotice(false);
      if (event === CANCEL_IMPORT_ASK || (typeof event !== 'function' && !gated(event))) {
        press.current?.abort();
        press.current = null;
        setAsking(false);
        if (event !== CANCEL_IMPORT_ASK) dispatch(event);
      } else if (!press.current) {
        const controller = new AbortController();
        press.current = controller;
        setAsking(true);
        void start(event, controller, signal);
      }
    },
    [bind, dispatch, gated, start]
  );
  return { act, confirm, asking, notice, over, commit, takeTicket };
}

const SHARED_PRESSES = new Set(['outcome', 'renew', 'retry', 'page']);

export function gatedImportPress(
  event: { type: string } & Partial<{ confirmed: boolean }>,
  owed: unknown
) {
  return (
    SHARED_PRESSES.has(event.type) || (event.type === 'leave' && event.confirmed && owed !== null)
  );
}
