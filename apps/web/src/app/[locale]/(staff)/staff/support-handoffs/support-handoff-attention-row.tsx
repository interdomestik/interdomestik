'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SupportHandoffRowDetailContext } from './support-handoff-row-detail';

export const SUPPORT_HANDOFF_ATTENTION_RESOLVED_EVENT = 'support-handoff-attention-resolved';

type Props = Readonly<{
  children: ReactNode;
  handoffId: string;
  isAttentionQueue: boolean;
}>;

type SupportHandoffAttentionResolvedDetail = Readonly<{
  handoffId?: string;
}>;

function isAttentionResolvedEvent(
  event: Event
): event is CustomEvent<SupportHandoffAttentionResolvedDetail> {
  return event instanceof CustomEvent;
}

/**
 * Before a resolved row leaves the list, return focus to that same list when focus was inside
 * the row (or already dropped to the body). Focus held elsewhere on the page is never taken.
 */
function returnFocusToList(row: HTMLElement | null) {
  const list = row?.parentElement;
  if (!row || !list) return;
  const active = row.ownerDocument.activeElement;
  if (active && active !== row.ownerDocument.body && !row.contains(active)) return;
  list.focus();
}

export function SupportHandoffAttentionRow({ children, handoffId, isAttentionQueue }: Props) {
  const [isResolved, setIsResolved] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [isDetailOpen, setDetailOpen] = useState(false);
  const rowDetail = useMemo(
    () => ({ isOpen: isDetailOpen, setOpen: setDetailOpen, toggleRef }),
    [isDetailOpen]
  );

  useEffect(() => {
    if (!isAttentionQueue) return;

    function handleAttentionResolved(event: Event) {
      if (isAttentionResolvedEvent(event) && event.detail.handoffId === handoffId) {
        returnFocusToList(rowRef.current);
        setIsResolved(true);
      }
    }

    globalThis.addEventListener(SUPPORT_HANDOFF_ATTENTION_RESOLVED_EVENT, handleAttentionResolved);
    return () =>
      globalThis.removeEventListener(
        SUPPORT_HANDOFF_ATTENTION_RESOLVED_EVENT,
        handleAttentionResolved
      );
  }, [handoffId, isAttentionQueue]);

  if (isResolved) return null;

  return (
    <div
      ref={rowRef}
      className="grid grid-cols-1 items-start gap-4 px-4 py-4 text-sm md:grid-cols-6"
      data-testid="staff-support-handoffs-row"
    >
      <SupportHandoffRowDetailContext.Provider value={rowDetail}>
        {children}
      </SupportHandoffRowDetailContext.Provider>
    </div>
  );
}
