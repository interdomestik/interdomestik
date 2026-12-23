'use client';

import type {
  acceptSupportHandoff,
  closeSupportHandoff,
  reassignSupportHandoff,
} from '@/actions/support-handoffs/lifecycle';
import { Button } from '@interdomestik/ui';
import { useRouter } from 'next/navigation';
import { Fragment, useId, useState, type FormEvent, type ReactNode } from 'react';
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
  const [round, setRound] = useState(0);
  const messageId = useId();
  const testId = `staff-support-handoff-${step}`;

  async function send(formData: FormData): Promise<void> {
    const nextStaffId = formData.get('nextStaffId')?.toString();
    const state = await submit({ label, nextStaffId, reference }, () => action(null, formData));
    // A new round starts with empty fields.
    if (state === 'done') setRound(current => current + 1);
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
    // The browser has already explained a missing field when staff submit; nothing incomplete is sent.
    if (event.currentTarget.checkValidity()) start(new FormData(event.currentTarget));
  }

  return (
    <form
      action={start}
      onSubmit={handleSubmit}
      className="space-y-2"
      data-testid={`${testId}-form`}
    >
      <input type="hidden" name="handoffId" value={handoffId} />
      <input type="hidden" name="expectedVersion" value={expectedVersion} />
      <Fragment key={round}>{children}</Fragment>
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
