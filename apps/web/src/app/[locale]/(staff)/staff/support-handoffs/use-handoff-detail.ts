'use client';

import { getSupportHandoffDetail } from '@/actions/support-handoffs/detail';
import { updateSupportHandoffPublicResponse } from '@/actions/support-handoffs/response';
import type { SupportHandoffStaffDetail } from '@interdomestik/domain-claims/support-handoffs/types';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { SUPPORT_HANDOFF_ATTENTION_RESOLVED_EVENT } from './support-handoff-attention-row';
import { useHandoffStep } from './support-handoff-outcomes';

type Params = Readonly<{
  handoffId: string;
  label: string;
  reference: string;
  unavailable: string;
}>;

export function useHandoffDetail({ handoffId, label, reference, unavailable }: Params) {
  const [detail, setDetail] = useState<SupportHandoffStaffDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  // The list keeps the outcome: this panel and its row can be gone before the answer arrives.
  const step = useHandoffStep(handoffId, 'response');
  // The unsent text outlives a refusal, a new version and a collapsed panel; null means untouched.
  // A row that comes back after a refusal starts with the refused text.
  const [draft, setDraft] = useState<string | null>(step.submission?.text ?? null);
  const router = useRouter();
  const readGeneration = useRef(0);
  useEffect(
    () => () => {
      readGeneration.current += 1;
    },
    []
  );

  async function readDetail(): Promise<boolean> {
    const generation = ++readGeneration.current;
    setError(null);
    try {
      const result = await getSupportHandoffDetail(handoffId);
      if (generation !== readGeneration.current) return false;
      if (!result || 'kind' in result) {
        setError(unavailable);
        return false;
      }
      setDetail(result);
      return true;
    } catch {
      if (generation !== readGeneration.current) return false;
      setError(unavailable);
      return false;
    }
  }

  function retryDetail(): void {
    startTransition(async () => {
      await readDetail();
    });
  }

  async function sendPublicResponse(formData: FormData): Promise<void> {
    const value = formData.get('publicResponse');
    const submitted = typeof value === 'string' ? value : '';
    setError(null);
    setDraft(submitted);
    const state = await step.submit({ label, reference, text: submitted }, () =>
      updateSupportHandoffPublicResponse(null, formData)
    );
    if (state === 'unconfirmed') {
      // An ambiguous write is never automatically replayed. Retry only reloads detail.
      setError(unavailable);
      return;
    }
    // The reread brings the current version after a refusal too.
    if (!(await readDetail()) || state === 'refused') return;
    setDraft(current => (current === submitted ? null : current));
    router.refresh();
    globalThis.dispatchEvent(
      new CustomEvent(SUPPORT_HANDOFF_ATTENTION_RESOLVED_EVENT, {
        detail: { handoffId },
      })
    );
  }

  function changeDraft(text: string): void {
    setDraft(text);
    step.keepChanges({ text });
  }

  // Not awaited by the form: a pending answer must not hold back a change of the filters.
  function submitPublicResponse(formData: FormData): void {
    if (!step.isPending) void sendPublicResponse(formData);
  }

  return {
    detail,
    draft,
    error,
    isPending,
    isResponsePending: step.isPending,
    responseMessage: step.message,
    retryDetail,
    changeDraft,
    submitPublicResponse,
  };
}
