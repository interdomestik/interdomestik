'use client';

import { useRef, useState } from 'react';

import type { ContactPage } from '@/actions/office-agent-contact.projection';
import type { ActionResult } from '@/lib/safe-action.types';

export function useContactPanelState<Row>(
  initial: ContactPage<Row> | null,
  load: (cursor?: string) => ActionResult<ContactPage<Row>>
) {
  const [page, setPage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<'saved' | 'failed' | null>(null);
  const inFlight = useRef(false);

  async function read(cursor?: string) {
    try {
      const result = await load(cursor);
      const next = result.success ? result.data : undefined;
      if (!next) {
        setPage(null);
        return;
      }
      setPage(previous =>
        cursor && previous ? { ...next, requests: previous.requests.concat(next.requests) } : next
      );
    } catch {
      setPage(null);
    }
  }

  async function run(operation: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      await operation();
    } catch {
      setFeedback('failed');
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return { page, busy, feedback, setFeedback, read, run };
}
