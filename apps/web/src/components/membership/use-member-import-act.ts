import { useCallback, useRef, useState, type Dispatch } from 'react';
import { flushSync } from 'react-dom';
import { askSamePerson, type AccountAnswer } from './member-import-ask';
import type { useMemberImportScope } from './use-member-import-scope';

type Scope = Pick<ReturnType<typeof useMemberImportScope>, 'bind' | 'end'>;

export function useMemberImportAct<Event extends { type: string }>(
  scope: Scope,
  dispatch: Dispatch<Event>,
  gated: (event: Event) => boolean,
  prepare: (event: Event) => Event | Promise<Event>,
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
      const run = async () => {
        const answer = await askSamePerson({
          expected,
          signal: cancel ?? signal,
          alive: () => alive() && valid(),
        });
        deliver(answer);
      };
      lane.current = lane.current.then(run);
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
    (valid: () => boolean, send: () => void, lost: () => void) => {
      ask(valid, answer => {
        if (answer === 'same') send();
        if (answer === 'unconfirmed') lost();
        if (answer === 'other') finish();
      });
    },
    [ask, finish]
  );

  const start = useCallback(
    async (event: Event, controller: AbortController, alive: () => boolean) => {
      const prepared = await prepare(event);
      if (controller.signal.aborted || !alive()) return;
      ask(
        alive,
        answer => {
          if (press.current !== controller || !alive()) return;
          press.current = null;
          controller.abort();
          setAsking(false);
          if (answer === 'same') commit(prepared);
          if (answer === 'unconfirmed') setNotice(true);
          if (answer === 'other') finish();
        },
        controller.signal
      );
    },
    [ask, commit, finish, prepare]
  );

  const act = useCallback(
    (event: Event) => {
      const { alive, signal } = bind();
      if (!signal || !alive()) return;
      setNotice(false);
      if (!gated(event)) {
        press.current?.abort();
        press.current = null;
        setAsking(false);
        dispatch(event);
      } else if (!press.current) {
        const controller = new AbortController();
        signal.addEventListener('abort', () => controller.abort(), {
          once: true,
          signal: controller.signal,
        });
        press.current = controller;
        setAsking(true);
        void start(event, controller, alive);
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
