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
    { key: 'status', header: t('table.status'), className: 'w-[120px]' },
    { key: 'branch', header: t('table.branch') },
    { key: 'lead', header: t('table.lead') },
    { key: 'proof', header: t('table.proof') },
    { key: 'amount', header: t('table.amount') },
  ];

  if (historyMode) {
    columns.push({ key: 'verifier', header: t('table.verifier') });
  }

  // History rows offer only the activation resend; queue rows carry the verification decisions.
  // On a phone the row is a card and is opened by its own button.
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
      <>
        <DetailsButton id={req.id} onViewDetails={onViewDetails} className="md:hidden" />
        {req.memberActivationPending && (
          <ResendActivationInviteButton id={req.id} onResend={onResendInvite} />
        )}
      </>
    );
  };

  const rows = data.map(req => ({
    id: req.id,
    testId: 'cash-verification-row',
    onClick: () => onViewDetails(req.id),
    cells: [
      <div key={`${req.id}-status`} className="w-fit md:w-auto md:py-3 md:pl-4">
        <VerificationStatusSpine status={req.status} isResubmission={req.isResubmission} compact />
      </div>,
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

  return (
    <OpsTable
      columns={columns}
      rows={rows}
      emptyLabel={t('empty_state')}
      mobileCards="actions"
      actionsHeader={
        !historyMode || data.some(req => req.memberActivationPending)
          ? t('table.actions')
          : undefined
      }
    />
  );
}
