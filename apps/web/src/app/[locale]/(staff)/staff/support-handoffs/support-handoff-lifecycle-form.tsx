'use client';

import type {
  acceptSupportHandoff,
  closeSupportHandoff,
  reassignSupportHandoff,
} from '@/actions/support-handoffs/lifecycle';
import { Button } from '@interdomestik/ui';
import { useRouter } from 'next/navigation';
import { useId, useRef, type FormEvent, type ReactNode } from 'react';
import { HandoffStepMessage, useHandoffStep, type HandoffStep } from './support-handoff-outcomes';

type Props = Readonly<{
  action: typeof acceptSupportHandoff | typeof closeSupportHandoff | typeof reassignSupportHandoff;
  children?: ReactNode;
  expectedVersion: number;
  handoffId: string;
  label: string;
  reference: string;
  step: Exclude<HandoffStep, 'response'>;
  variant?: 'outline';
}>;

/** One lifecycle step. The list keeps its outcome, because it outlives this form and its row. */
export function SupportHandoffLifecycleForm({
  action,
  children,
  expectedVersion,
  handoffId,
  label,
  reference,
  step,
  variant,
}: Props) {
  const { isPending, message, submit } = useHandoffStep(handoffId, step);
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const messageId = useId();
  const testId = `staff-support-handoff-${step}`;

  async function send(formData: FormData): Promise<void> {
    const state = await submit({ label, reference }, () => action(null, formData));
    if (state === 'done') formRef.current?.reset();
    // The refresh brings the current version, or removes a step that is no longer possible.
    else router.refresh();
  }

  // Not awaited by the form: a pending answer must not hold back a change of the filters.
  function start(formData: FormData): void {
    if (!isPending) void send(formData);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // React empties a form after its action, but a refused reason has to stay.
    event.preventDefault();
    start(new FormData(event.currentTarget));
  }

  return (
    <form
      ref={formRef}
      action={start}
      onSubmit={handleSubmit}
      className="space-y-2"
      data-testid={`${testId}-form`}
    >
      <input type="hidden" name="handoffId" value={handoffId} />
      <input type="hidden" name="expectedVersion" value={expectedVersion} />
      {children}
      <Button
        type="submit"
        size="sm"
        variant={variant}
        disabled={isPending}
        aria-describedby={message ? messageId : undefined}
        data-testid={testId}
      >
        {label}
      </Button>
      {message ? <HandoffStepMessage id={messageId} message={message} /> : null}
    </form>
  );
}
