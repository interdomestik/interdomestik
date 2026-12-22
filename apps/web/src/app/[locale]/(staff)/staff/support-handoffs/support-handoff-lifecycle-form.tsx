'use client';

import type {
  acceptSupportHandoff,
  closeSupportHandoff,
  reassignSupportHandoff,
} from '@/actions/support-handoffs/lifecycle';
import { Button } from '@interdomestik/ui';
import { useRouter } from 'next/navigation';
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useReportHandoffRefusal } from './support-handoff-list';

type Outcome = Awaited<
  ReturnType<
    typeof acceptSupportHandoff | typeof closeSupportHandoff | typeof reassignSupportHandoff
  >
>;

type Props = Readonly<{
  action: (previous: unknown, formData: FormData) => Promise<Outcome>;
  children?: ReactNode;
  expectedVersion: number;
  handoffId: string;
  label: string;
  subject: string;
  testId: string;
  variant?: 'outline';
}>;

/** One lifecycle step. A refusal is reported to the list, which outlives this form and its row. */
export function SupportHandoffLifecycleForm({
  action,
  children,
  expectedVersion,
  handoffId,
  label,
  subject,
  testId,
  variant,
}: Props) {
  const [outcome, submit, isPending] = useActionState<Outcome | null, FormData>(action, null);
  const reportRefusal = useReportHandoffRefusal();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!outcome) return;
    if (outcome.success) {
      formRef.current?.reset();
      return;
    }
    reportRefusal(handoffId, { label, subject });
    // The refresh brings the current version, or removes a step that is no longer possible.
    router.refresh();
    // Only a new outcome is reported, never a new label or router.
  }, [outcome]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // React empties a form after its action, but a refused reason has to stay.
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    reportRefusal(handoffId, null);
    startTransition(() => submit(formData));
  }

  return (
    <form
      ref={formRef}
      action={submit}
      onSubmit={handleSubmit}
      className="space-y-2"
      data-testid={`${testId}-form`}
    >
      <input type="hidden" name="handoffId" value={handoffId} />
      <input type="hidden" name="expectedVersion" value={expectedVersion} />
      {children}
      <Button type="submit" size="sm" variant={variant} disabled={isPending} data-testid={testId}>
        {label}
      </Button>
    </form>
  );
}
