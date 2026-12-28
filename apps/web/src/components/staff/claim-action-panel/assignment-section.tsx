'use client';

import { Button } from '@interdomestik/ui';
import { Loader2 } from 'lucide-react';

import { useClaimActionPanel } from './context';
import {
  UNASSIGNED_PLACEHOLDER_OPTION_ID,
  type RenderedAssignmentOption,
} from './assignment-helpers';

type AssignmentSectionProps = {
  assignmentLabel: string;
  renderedAssignmentOptions: ReadonlyArray<RenderedAssignmentOption>;
  selectedAssigneeId: string;
  setSelectedAssigneeId: (value: string) => void;
  hasAssignmentChanged: boolean;
  hasAssignableOptions: boolean;
  /** Staff may change the assignment only of an unassigned case or their own (order #112.5b). */
  canChangeAssignment: boolean;
  onAssign: () => void;
};

export function AssignmentSection({
  assignmentLabel,
  renderedAssignmentOptions,
  selectedAssigneeId,
  setSelectedAssigneeId,
  hasAssignmentChanged,
  hasAssignableOptions,
  canChangeAssignment,
  onAssign,
}: AssignmentSectionProps) {
  const { isPending, t } = useClaimActionPanel();

  const selected = renderedAssignmentOptions.find(option => option.id === selectedAssigneeId);
  const prompt = selected?.id === UNASSIGNED_PLACEHOLDER_OPTION_ID ? selected.label : null;
  return (
    <div className="min-w-0 space-y-3 rounded-xl border bg-muted/30 p-3 [overflow-wrap:anywhere]">
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
        <div>
          <p className="text-base font-semibold">{t('staff_actions.assignment.title')}</p>
          <dl className="mt-2">
            <dt className="text-sm text-muted-foreground">
              {t('staff_actions.assignment.current_assignee')}
            </dt>
            <dd className="font-semibold" data-testid="staff-assignment-current">
              {assignmentLabel}
            </dd>
          </dl>
        </div>
        <div className="min-w-0 space-y-2">
          <label htmlFor="staff-assignment-select" className="block text-sm font-semibold">
            {t('staff_actions.assignment.assign_claim')}
          </label>
          {prompt && (
            <p id="staff-assignment-prompt" className="text-sm">
              {prompt}
            </p>
          )}
          <select
            aria-describedby={prompt ? 'staff-assignment-prompt' : undefined}
            id="staff-assignment-select"
            className="min-h-12 w-full min-w-0 rounded-lg border border-input bg-background px-2 py-2 text-base"
            data-testid="staff-assignment-select"
            disabled={isPending || !hasAssignableOptions || !canChangeAssignment}
            onChange={event => setSelectedAssigneeId(event.target.value)}
            value={selectedAssigneeId}
          >
            {renderedAssignmentOptions.map(option => (
              <option key={option.id} value={option.id} disabled={option.disabled}>
                {option.id === UNASSIGNED_PLACEHOLDER_OPTION_ID ? '—' : option.label}
              </option>
            ))}
          </select>
          {hasAssignmentChanged && selected && (
            <p className="text-sm font-semibold" data-testid="staff-assignment-selection">
              {selected.label}
            </p>
          )}
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <Button
          className="h-auto !min-h-14 w-full whitespace-normal py-3 text-base sm:w-auto"
          onClick={onAssign}
          disabled={isPending || !hasAssignmentChanged || !canChangeAssignment}
          data-testid="staff-assign-claim-button"
        >
          {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t('staff_actions.assignment.save')}
        </Button>
      </div>
    </div>
  );
}
