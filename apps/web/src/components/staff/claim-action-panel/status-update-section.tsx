'use client';

import type {
  AcceptedRecoveryPrerequisitesSnapshot,
  ClaimStatus,
} from '@/actions/staff-claims.core';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@interdomestik/ui';
import { Loader2 } from 'lucide-react';

import { useClaimActionPanel } from './context';
import type { ClaimStatusOption } from './types';
import { StatusSaveRecovery } from './status-save-recovery';

type StatusUpdateSectionProps = {
  allowanceOverrideReason: string;
  hasStatusChanged: boolean;
  note: string;
  renderedStatusOptions: ReadonlyArray<ClaimStatusOption>;
  requiresAcceptedRecoveryAgreement: boolean;
  requiresAcceptedRecoveryCollectionPath: boolean;
  requiresAcceptedRecoveryDecision: boolean;
  requiresCommercialScopeRestriction: boolean;
  requiresMatterAllowanceGuard: boolean;
  resolvedCommercialScope: AcceptedRecoveryPrerequisitesSnapshot['commercialScope'];
  status: ClaimStatus;
  onStatusUpdate: () => void;
  statusSaveUnconfirmed: boolean;
  onHistoryChecked: () => void;
  setAllowanceOverrideReason: (value: string) => void;
  setNote: (value: string) => void;
  setStatus: (value: ClaimStatus) => void;
};

export function StatusUpdateSection({
  allowanceOverrideReason,
  hasStatusChanged,
  note,
  renderedStatusOptions,
  requiresAcceptedRecoveryAgreement,
  requiresAcceptedRecoveryCollectionPath,
  requiresAcceptedRecoveryDecision,
  requiresCommercialScopeRestriction,
  requiresMatterAllowanceGuard,
  resolvedCommercialScope,
  status,
  onStatusUpdate,
  statusSaveUnconfirmed,
  onHistoryChecked,
  setAllowanceOverrideReason,
  setNote,
  setStatus,
}: StatusUpdateSectionProps) {
  const { isPending, t } = useClaimActionPanel();

  return (
    <div className="min-w-0 space-y-4 rounded-xl border p-3 [overflow-wrap:anywhere]">
      <div className="space-y-2">
        <label htmlFor="claim-status-select" className="block text-base font-semibold">
          {t('staff_actions.status_update.title')}
        </label>
        <Select
          value={status}
          onValueChange={value => setStatus(value as ClaimStatus)}
          disabled={isPending}
        >
          <SelectTrigger
            id="claim-status-select"
            className="h-auto !min-h-12 whitespace-normal text-start [&>span]:line-clamp-none [&>span]:min-w-0"
          >
            <SelectValue placeholder={t('staff_actions.status_update.select_status')} />
          </SelectTrigger>
          <SelectContent className="max-w-[calc(100vw-2rem)]">
            {renderedStatusOptions.map(s => (
              <SelectItem
                key={s.value}
                value={s.value}
                className="min-h-11 whitespace-normal [overflow-wrap:anywhere]"
              >
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <label htmlFor="claim-status-note" className="text-sm font-medium">
          {t('staff_actions.status_update.note_label')}{' '}
          <span
            className="mt-1 block rounded-lg bg-[hsl(var(--info-soft))] px-2 py-2 text-sm font-semibold text-[hsl(var(--info-soft-foreground))] forced-colors:border"
            data-testid="staff-status-note-audience"
          >
            {t('staff_actions.status_update.visible_to_member')}
          </span>
        </label>
        <Textarea
          id="claim-status-note"
          placeholder={t('staff_actions.status_update.note_placeholder')}
          value={note}
          onChange={event => setNote(event.target.value)}
          disabled={isPending}
          className="min-h-28 w-full min-w-0 text-base"
        />
      </div>

      {requiresAcceptedRecoveryDecision ? (
        <p className="text-xs text-muted-foreground">
          {t('staff_actions.status_update.requires_recovery_decision')}
        </p>
      ) : null}

      {requiresCommercialScopeRestriction ? (
        <p className="text-xs text-muted-foreground">{resolvedCommercialScope.enforcementError}</p>
      ) : null}

      {requiresAcceptedRecoveryAgreement ? (
        <p className="text-xs text-muted-foreground">
          {t('staff_actions.status_update.requires_escalation_agreement')}
        </p>
      ) : null}

      {requiresAcceptedRecoveryCollectionPath ? (
        <p className="text-xs text-muted-foreground">
          {t('staff_actions.status_update.requires_collection_path')}
        </p>
      ) : null}

      {requiresMatterAllowanceGuard ? (
        <div className="space-y-2">
          <label htmlFor="claim-status-allowance-override" className="text-sm font-medium">
            {t('staff_actions.status_update.allowance_override_reason')}{' '}
            <span className="text-xs text-muted-foreground">({t('staff_actions.staff_only')})</span>
          </label>
          <p className="text-xs text-muted-foreground">
            {t('staff_actions.status_update.allowance_override_description')}
          </p>
          <Textarea
            id="claim-status-allowance-override"
            placeholder={t('staff_actions.status_update.allowance_override_placeholder')}
            value={allowanceOverrideReason}
            onChange={event => setAllowanceOverrideReason(event.target.value)}
            disabled={isPending}
            className="min-h-[80px]"
          />
        </div>
      ) : null}

      {statusSaveUnconfirmed && <StatusSaveRecovery onHistoryChecked={onHistoryChecked} />}

      <Button
        className="h-auto !min-h-14 w-full whitespace-normal py-3 text-base"
        onClick={onStatusUpdate}
        disabled={
          isPending ||
          statusSaveUnconfirmed ||
          (!hasStatusChanged && !note.trim()) ||
          requiresCommercialScopeRestriction ||
          requiresAcceptedRecoveryDecision ||
          requiresAcceptedRecoveryAgreement ||
          requiresAcceptedRecoveryCollectionPath
        }
        data-testid="staff-update-claim-button"
      >
        {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {t('staff_actions.status_update.save')}
      </Button>
    </div>
  );
}
