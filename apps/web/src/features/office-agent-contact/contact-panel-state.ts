'use client';

import { useRef, useState } from 'react';

import type { ContactPage } from '@/actions/office-agent-contact.projection';
import type { ActionResult } from '@/lib/safe-action.types';

// An unavailable result still has its own identity when the server sends a fresh snapshot.
export type ContactPanelSnapshot<Row> = Readonly<{ page: ContactPage<Row> | null }>;

export function useContactPanelState<Row>(
  initial: ContactPanelSnapshot<Row>,
  load: (cursor?: string) => ActionResult<ContactPage<Row>>
) {
  const [snapshot, setSnapshot] = useState(() => ({ source: initial, page: initial.page }));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<'saved' | 'failed' | null>(null);
  const inFlight = useRef(false);

  const { source } = snapshot;
  if (source !== initial) {
    setSnapshot({ source: initial, page: initial.page });
  }

  function replacePage(next: ContactPage<Row> | null, append: boolean) {
    // A response started for an earlier server snapshot cannot repopulate its rows.
    setSnapshot(current => {
      if (current.source !== source) return current;
      const page =
        append && next && current.page
          ? { ...next, requests: current.page.requests.concat(next.requests) }
          : next;
      return { source, page };
    });
  }

  async function read(cursor?: string) {
    try {
      const result = await load(cursor);
      replacePage(result.success ? (result.data ?? null) : null, Boolean(cursor));
    } catch {
      replacePage(null, false);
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

  return { page: snapshot.page, busy, feedback, setFeedback, read, run };
}
