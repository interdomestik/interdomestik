'use client';

import { useState } from 'react';
import { useHandoffStep, type HandoffStep } from './support-handoff-outcomes';

type Props = Readonly<{
  handoffId: string;
  label: string;
  step: Extract<HandoffStep, 'close' | 'reassign'>;
}>;

/** The reason of a step. A form that comes back after a refusal starts with the refused text. */
export function SupportHandoffReasonInput({ handoffId, label, step }: Props) {
  const { submission } = useHandoffStep(handoffId, step);
  const [initial] = useState(submission?.text ?? '');

  return (
    <input
      name="reason"
      className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
      defaultValue={initial}
      placeholder={label}
      aria-label={label}
      required
      data-testid={`staff-support-handoff-${step}-reason`}
    />
  );
}
