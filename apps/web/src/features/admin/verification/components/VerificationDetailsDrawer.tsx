'use client';

import { Check, HelpCircle, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { OpsActionBar, OpsDrawer, OpsQueryState } from '@/components/ops';
import { OfficeDecisionDialog } from '@/components/ops/OfficeDecisionDialog';
import { CaseNextStepPanel } from '@/components/office/case-record-panels';
import { FormPanel } from '@/components/office/form-panel';
import styles from './verification-standard.module.css';
import { getVerificationActions } from '@/components/ops/adapters/verification';
import { useCashDecision } from './use-cash-decision';
import { type CashVerificationDetailsDTO } from '../server/types';
import { VerificationDocuments } from './VerificationDocuments';
import { VerificationSummary } from './VerificationSummary';
import { VerificationTimeline } from './VerificationTimeline';
import { AmountCell, BranchCell, PaymentIdentity } from './v2/VerificationRowCells';
import { VerifierCell } from './v2/VerifierCell';

import { VerificationNoteConfirmation } from './VerificationActionDialog';
import { fetchVerificationDetails } from './verification-details-fetch';

interface VerificationDetailsDrawerProps {
  attemptId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onActionComplete: () => void;
  viewerRole?: string | null;
}

export function VerificationDetailsDrawer({
  attemptId,
  isOpen,
  onClose,
  onActionComplete,
  viewerRole,
}: VerificationDetailsDrawerProps) {
  const t = useTranslations('admin.leads');
  const [data, setData] = useState<CashVerificationDetailsDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [note, setNote] = useState('');
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<'reject' | 'needs_info' | null>(null);
  // Per payment: an answer still on its way for one payment never locks another.
  const [pendingIds, setPendingIds] = useState<readonly string[]>([]);
  const actionPending = attemptId !== null && pendingIds.includes(attemptId);
  const [approveOpen, setApproveOpen] = useState(false);

  useEffect(() => {
    setApproveOpen(false);
    if (!isOpen || !attemptId) {
      setData(null);
      setLoading(false);
      setError(false);
      setNotFound(false);
      setShowNoteInput(false);
      setPendingDecision(null);
      setNote('');
      return undefined;
    }
    setNote('');
    setShowNoteInput(false);
    setPendingDecision(null);
    setData(null);
    let active = true;
    setLoading(true);
    setError(false);
    setNotFound(false);
    fetchVerificationDetails(attemptId).then(
      result => {
        if (!active) return;
        setLoading(false);
        if (result.kind === 'ok') {
          setData(result.data);
          return;
        }
        // An unknown id (stale or hand-edited link) is a calm not-found state, not a failure toast.
        setNotFound(result.kind === 'not_found');
        setError(result.kind === 'error');
        if (result.kind === 'error') toast.error(t('toasts.error'));
      },
      () => {
        if (!active) return;
        setLoading(false);
        setError(true);
        toast.error(t('toasts.error'));
      }
    );
    return () => {
      active = false;
    };
  }, [isOpen, attemptId, t]);

  const shown = useRef(attemptId);
  useEffect(() => {
    shown.current = attemptId;
  }, [attemptId]);
  const submitDecision = useCashDecision(t, answeredId => {
    onActionComplete();
    // A late answer closes only its own payment, never the one opened after it.
    if (shown.current !== answeredId) return;
    setApproveOpen(false);
    onClose();
  });
  const initiateAction = (decision: 'reject' | 'needs_info') => {
    setPendingDecision(decision);
    setShowNoteInput(true);
  };

  const executeVerify = async (decision: 'approve' | 'reject' | 'needs_info') => {
    if (!attemptId) return;

    // Validation
    if ((decision === 'reject' || decision === 'needs_info') && !note.trim()) {
      toast.error(t('toasts.note_required'));
      return;
    }

    if (data?.id !== attemptId) return;
    setPendingIds(current => [...current, attemptId]);
    try {
      await submitDecision(
        attemptId,
        data.observedVersion,
        decision,
        decision === 'approve' ? undefined : note
      );
    } finally {
      setPendingIds(current => current.filter(id => id !== attemptId));
    }
  };

  const actions = data
    ? getVerificationActions({
        status: data.status,
        onApprove: () => setApproveOpen(true),
        onReject: () => initiateAction('reject'),
        onNeedsInfo: () => initiateAction('needs_info'),
        labels: {
          approve: t('actions.approve'),
          reject: t('actions.reject'),
          needsInfo: t('actions.needs_info'),
        },
        icons: {
          approve: <Check className="w-4 h-4 mr-2" />,
          reject: <X className="w-4 h-4 mr-2" />,
          needsInfo: <HelpCircle className="w-4 h-4 mr-2" />,
        },
      })
    : null;

  return (
    <OpsDrawer
      open={isOpen}
      onOpenChange={open => {
        if (!open && !actionPending) onClose();
      }}
      title={t('drawer.title')}
      appearance="office"
      headingHidden={Boolean(data)}
      descriptionText={t('drawer.description')}
      closeLabel={t('actions.cancel')}
    >
      <OpsQueryState
        loading={loading}
        error={error}
        isEmpty={notFound || (!data && !loading && !error)}
        loadingLabel={t('drawer.loading')}
        errorLabel={t('drawer.load_error')}
        emptyTitle={t('drawer.not_found_title')}
        emptySubtitle={t('drawer.not_found_description')}
        emptyTestId="verification-details-not-found"
      >
        {data && (
          <div className={styles.record}>
            <VerificationSummary data={data} />
            <CaseNextStepPanel
              title={t('drawer.title')}
              step={t('drawer.description')}
              action={
                actions && (
                  <div className="space-y-2">
                    <PaymentIdentity request={data} />
                    <OpsActionBar
                      primary={actions.primary}
                      secondary={actions.secondary}
                      className="[&_button]:min-h-11"
                    >
                      {showNoteInput && pendingDecision && (
                        <VerificationNoteConfirmation
                          request={data}
                          decision={pendingDecision}
                          note={note}
                          onNoteChange={setNote}
                          pending={actionPending}
                          onCancel={() => {
                            setShowNoteInput(false);
                            setNote('');
                          }}
                          onConfirm={() => executeVerify(pendingDecision)}
                        />
                      )}
                    </OpsActionBar>
                  </div>
                )
              }
            />
            <dl className={`${styles.recordPanel} ${styles.facts}`}>
              <div>
                <dt className="text-sm text-muted-foreground">{t('table.amount')}</dt>
                <dd>
                  <AmountCell request={data} />
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">{t('table.branch')}</dt>
                <dd>
                  <BranchCell request={data} />
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">{t('table.agent')}</dt>
                <dd>{data.agentName}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">{t('table.verifier')}</dt>
                <dd>
                  <VerifierCell request={data} viewerRole={viewerRole} />
                </dd>
              </div>
            </dl>
            <VerificationDocuments documents={data.documents} viewerRole={viewerRole} />
            <div className={styles.recordPanel}>
              <VerificationTimeline timeline={data.timeline} />
            </div>
            {actions && data.id === attemptId && (
              <OfficeDecisionDialog
                open={approveOpen}
                appearance="office"
                title={t('actions.approve')}
                description={t('dialogs.approve_consequence')}
                cancelLabel={t('actions.cancel')}
                confirmLabel={t('actions.approve')}
                confirmTestId="verification-drawer-confirm-approve"
                pending={actionPending}
                onClose={() => setApproveOpen(false)}
                onConfirm={() => executeVerify('approve')}
              >
                <FormPanel summary={<PaymentIdentity request={data} />} />
              </OfficeDecisionDialog>
            )}
          </div>
        )}
      </OpsQueryState>
    </OpsDrawer>
  );
}
