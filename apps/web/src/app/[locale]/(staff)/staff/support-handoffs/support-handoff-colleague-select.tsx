'use client';

import { useState } from 'react';
import { useHandoffStep } from './support-handoff-outcomes';

type Props = Readonly<{
  colleagues: readonly Readonly<{ id: string; name: string }>[];
  currentStaffId: string;
  handoffId: string;
  label: string;
  placeholder: string;
}>;

/**
 * The colleague a handoff goes to. A choice that is no longer offered becomes empty, never another
 * colleague, and the required field then stops the form until staff choose again.
 */
export function SupportHandoffColleagueSelect({
  colleagues,
  currentStaffId,
  handoffId,
  label,
  placeholder,
}: Props) {
  const { submission } = useHandoffStep(handoffId, 'reassign');
  // A row that comes back after a refusal starts with the colleague who was submitted.
  const [chosen, setChosen] = useState(submission?.nextStaffId ?? currentStaffId);
  const isOffered = colleagues.some(colleague => colleague.id === chosen);
  if (chosen && !isOffered) setChosen('');

  return (
    <select
      name="nextStaffId"
      aria-label={label}
      className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
      value={isOffered ? chosen : ''}
      onChange={event => setChosen(event.target.value)}
      required
      data-testid="staff-support-handoff-reassign-staff"
    >
      <option value="" disabled>
        {placeholder}
      </option>
      {colleagues.map(colleague => (
        <option key={colleague.id} value={colleague.id}>
          {colleague.name}
        </option>
      ))}
    </select>
  );
}
