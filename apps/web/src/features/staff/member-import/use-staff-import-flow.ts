'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { StaffSubmission } from './components/StaffMemberImportHistory';
import {
  checkOutcome,
  expired,
  isUnconfirmed,
  preview,
  renew,
  submit,
  type Attempt,
  type Eligible,
  type Phase,
} from './staff-import-requests';
import type { Scope } from './use-staff-imports';

const IDLE: Phase = { kind: 'idle' };
type Work = Extract<Phase, { kind: 'busy' }>['work'];

/** Whether the scope still allows the chosen predecessor, as far as the shown page can tell. */
function isSpent(chosen: StaffSubmission, scope: Extract<Scope, { page: number }>) {
  const shown = scope.data.submissions.find(item => item.listId === chosen.listId);
  if (shown) return !shown.correctable;
  // Missing from a complete history means gone. On one page of several it proves nothing.
  return scope.page === 1 && !scope.data.hasMore;
}

/**
 * The selection and the request it leads to. An answer is used only while its selection generation
 * and its request are both the latest.
 */
export function useStaffImportFlow(scope: Scope, refresh: (page: number) => Promise<void>) {
  const [file, setFile] = useState<File | null>(null);
  const [entity, setEntity] = useState('');
  const [predecessor, setPredecessor] = useState<StaffSubmission | null>(null);
  const [phase, setPhase] = useState<Phase>(IDLE);
  const [completed, setCompleted] = useState(0);
  const generation = useRef(0);
  const sequence = useRef(0);
  const working = useRef(false);

  const invalidate = useCallback(() => {
    generation.current += 1;
    working.current = false;
    setPhase(IDLE);
  }, []);
  const finish = useCallback((next: Phase) => {
    setPhase(next);
    setCompleted(count => count + 1);
  }, []);

  // Every later answer belongs to an unmounted selection.
  useEffect(
    () => () => {
      generation.current += 1;
    },
    []
  );

  const entities = 'data' in scope ? scope.data.entities : [];
  const chosen = entity || (entities.length === 1 ? entities[0].id : '');
  const listed = 'data' in scope ? scope.data.submissions : [];
  const correctable = listed.filter(item => item.correctable && item.entity === chosen);
  // What is sent is always what is shown, also while the history shows another page.
  const corrections =
    predecessor && !correctable.some(item => item.listId === predecessor.listId)
      ? [predecessor, ...correctable]
      : correctable;
  const heldEntity = 'attempt' in phase ? phase.attempt?.entity : undefined;

  // A selection that left the current scope takes its preview, tokens and pending answers with it,
  // before the new scope is painted.
  useLayoutEffect(() => {
    const hidden =
      scope.state === 'refused' || (scope.state === 'ready' && scope.data.entities.length === 0);
    const held = heldEntity || entity;
    const left =
      scope.state === 'ready' && held && !scope.data.entities.some(item => item.id === held);
    // The form unmounts with its native file input, so the file it held must go too.
    if (hidden) setFile(null);
    if (hidden || left) {
      setEntity('');
      setPredecessor(null);
      invalidate();
    }
  }, [entity, heldEntity, invalidate, scope]);

  useEffect(() => {
    if (scope.state === 'ready' && predecessor && isSpent(predecessor, scope)) setPredecessor(null);
  }, [predecessor, scope]);

  useEffect(() => {
    if (phase.kind !== 'eligible') return;
    const { attempt, ready } = phase;
    const timer = setTimeout(
      () => finish(expired(attempt)),
      Math.max(0, ready.expiresAt - Date.now())
    );
    return () => clearTimeout(timer);
  }, [finish, phase]);

  async function run(work: Work, request: () => Promise<Phase>): Promise<void> {
    if (working.current) return;
    working.current = true;
    const started = generation.current;
    const current = ++sequence.current;
    setPhase({ kind: 'busy', work });
    const next = await request();
    if (started !== generation.current || current !== sequence.current) return;
    working.current = false;
    finish(next);
    if (next.kind === 'result' && next.lists.length > 0) {
      // A recorded correction uses its predecessor up. A retained attempt keeps its own copy.
      setPredecessor(null);
      void refresh(1);
    }
  }

  function check() {
    // The form also submits with Enter, so the disabled button alone does not protect the attempt.
    if (isUnconfirmed(phase)) return;
    if (!file) {
      finish({ kind: 'noFile' });
      return;
    }
    const selection = { file, entity: chosen, predecessor: predecessor?.listId ?? '' };
    void run('checking', () => preview(selection));
  }

  return {
    phase,
    completed,
    entities,
    chosen,
    corrections,
    predecessor: predecessor?.listId ?? '',
    canCheck: phase.kind !== 'busy' && scope.state === 'ready' && !isUnconfirmed(phase),
    check,
    chooseEntity(value: string) {
      setEntity(value);
      setPredecessor(null);
      invalidate();
    },
    chooseFile(next: File | null) {
      setFile(next);
      invalidate();
    },
    choosePredecessor(listId: string) {
      setPredecessor(corrections.find(item => item.listId === listId) ?? null);
      invalidate();
    },
    submit: (attempt: Attempt, ready: Eligible) =>
      void run('submitting', () => submit(attempt, ready.proof)),
    checkOutcome: (attempt: Attempt) => void run('checkingOutcome', () => checkOutcome(attempt)),
    renew: (attempt: Attempt) => void run('checking', () => renew(attempt)),
  };
}
