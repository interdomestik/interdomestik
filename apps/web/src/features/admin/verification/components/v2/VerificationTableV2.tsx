'use client';

import { useTranslations } from 'next-intl';
import { OpsQueryState, OpsTable } from '@/components/ops';
import { CashVerificationRequestDTO } from '../../server/types';
import { ProofCell } from './ProofCell';
import { ResendActivationInviteButton } from './ResendActivationInviteButton';
import { DetailsButton, VerificationActions } from './VerificationActions';
import { AmountCell, BranchCell, LeadCell } from './VerificationRowCells';
import { VerificationStatusSpine } from './VerificationStatusSpine';
import { VerifierCell } from './VerifierCell';

interface VerificationTableV2Props {
  viewerRole?: string | null;
  data: CashVerificationRequestDTO[];
  historyMode: boolean;
  onViewDetails: (id: string) => void;
  readFailed?: boolean;
  onAction: (id: string, decision: 'reject' | 'needs_info') => void;
  onVerify: (id: string) => void;
  onResendInvite: (id: string) => Promise<void>;
}

export function VerificationTableV2({
  data,
  historyMode,
  onViewDetails,
  readFailed,
  onAction,
  onVerify,
  onResendInvite,
  viewerRole,
}: VerificationTableV2Props) {
  const t = useTranslations('admin.leads');

  const columns = [
    { key: 'status', header: t('table.status') },
    { key: 'branch', header: t('table.branch'), desktopOnly: true },
    { key: 'lead', header: t('table.lead') },
    { key: 'proof', header: t('table.proof'), desktopOnly: true },
    { key: 'amount', header: t('table.amount') },
  ];

  if (historyMode) {
    columns.push({ key: 'verifier', header: t('table.verifier'), desktopOnly: true });
  }

  // History rows have details and, when still pending, the activation resend.
  const actionsFor = (req: CashVerificationRequestDTO) => {
    if (!historyMode) {
      return (
        <VerificationActions
          id={req.id}
          onViewDetails={onViewDetails}
          onVerify={onVerify}
          onAction={onAction}
        />
      );
    }
    return (
      <div className="flex flex-wrap justify-end gap-2">
        <DetailsButton id={req.id} onViewDetails={onViewDetails} />
        {req.memberActivationPending && (
          <ResendActivationInviteButton id={req.id} onResend={onResendInvite} />
        )}
      </div>
    );
  };

  const rows = data.map(req => ({
    id: req.id,
    testId: 'cash-verification-row',
    onClick: () => onViewDetails(req.id),
    cells: [
      <VerificationStatusSpine
        key={`${req.id}-status`}
        status={req.status}
        isResubmission={req.isResubmission}
      />,
      <BranchCell key={`${req.id}-branch`} request={req} />,
      <LeadCell key={`${req.id}-lead`} request={req} />,
      <ProofCell key={`${req.id}-proof`} request={req} viewerRole={viewerRole} />,
      <AmountCell key={`${req.id}-amount`} request={req} />,
      ...(historyMode
        ? [<VerifierCell key={`${req.id}-verifier`} request={req} viewerRole={viewerRole} />]
        : []),
    ],
    actions: actionsFor(req),
  }));

  // A failed read must never look like an empty queue.
  if (readFailed) {
    return (
      <OpsQueryState appearance="office" error>
        {null}
      </OpsQueryState>
    );
  }

  const actionsLabel = t('table.actions');
  const showActionsLabel = !historyMode || data.some(req => req.memberActivationPending);

  return (
    <OpsTable
      columns={columns}
      rows={rows}
      emptyLabel={t('empty_state')}
      rowLayout="amount-actions"
      actionsHeader={
        showActionsLabel ? actionsLabel : <span className="sr-only">{actionsLabel}</span>
      }
    />
  );
}
