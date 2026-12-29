'use client';

import { ROLES } from '@interdomestik/shared-auth';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { useOpsSelectionParam, trackOpsEvent } from '@/components/ops';
import { useResponsiveSearch } from '@/hooks/use-responsive-search';
import { useSiblingNavigationCancel } from '@/hooks/use-sibling-navigation-cancel';
import { useCashDecision } from '../use-cash-decision';
import { resendActivationInviteAction } from '../../actions/verification';
import { type CashVerificationRequestDTO } from '../../server/types';
import { VerificationActionDialog } from '../VerificationActionDialog';
import { VerificationDetailsDrawer } from '../VerificationDetailsDrawer';
import { VerificationFiltersBar } from './VerificationFiltersBar';
import { VerificationKpis } from './VerificationKpis';
import { VerificationTableV2 } from './VerificationTableV2';
import { AmountCell } from './VerificationRowCells';
import { resendInviteToastKey } from '../approval-toast';

interface VerificationOpsCenterClientProps {
  initialData: CashVerificationRequestDTO[];
  initialParams: { view: 'queue' | 'history'; query: string };
  viewerRole?: string | null;
  readFailed?: boolean;
}

export function VerificationOpsCenterClient({
  initialData,
  initialParams,
  viewerRole,
  readFailed,
}: VerificationOpsCenterClientProps) {
  const t = useTranslations('admin.leads');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    selectedId: selectedAttemptId,
    setSelectedId: baseSetSelectedId,
    clearSelectedId: baseClearSelectedId,
    backToList,
  } = useOpsSelectionParam({ pushOnOpen: viewerRole === ROLES.branch_manager });

  // Shared responsive search: the draft stays editable while a navigation is
  // outstanding, and a burst of keystrokes commits once, after the last one.
  // Default param policy: the raw term is written as typed, an empty term
  // deletes the key, and every other param is left exactly as it is.
  const {
    draft: searchQuery,
    pendingKind,
    isNavigationPending,
    editDraft,
    requestNavigation,
    cancelScheduledSearch,
    getPendingKind,
  } = useResponsiveSearch({
    searchParams,
    searchKey: 'query',
    pathname,
    initialDraft: initialParams.query,
    navigate: query => {
      if (selectedAttemptId && !new URLSearchParams(query).has('selected') && backToList(query)) {
        return;
      }
      router.replace(`${pathname}?${query}`);
    },
  });

  // A real sibling navigation (sidebar, tab anchor) drops queued search work.
  useSiblingNavigationCancel(cancelScheduledSearch);

  // Selection navigation is programmatic, so the click listener cannot observe
  // it: the queued commit is dropped here, synchronously, before opening the drawer.
  const handleSelect = (id: string) => {
    trackOpsEvent({ surface: 'verification', action: 'select', entityId: id });
    cancelScheduledSearch(null);
    baseSetSelectedId(id);
  };

  const handleCloseDetails = () => {
    cancelScheduledSearch(null);
    baseClearSelectedId();
  };

  const [requests, setRequests] = useState(initialData);

  // Sync prop to state
  useEffect(() => {
    setRequests(initialData);
  }, [initialData]);

  // Action Dialog State
  const [actionDialogOpen, setActionDialogOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<CashVerificationRequestDTO | null>(null);
  const [pendingDecision, setPendingDecision] = useState<
    'approve' | 'reject' | 'needs_info' | null
  >(null);
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleViewChange = (view: 'queue' | 'history') => {
    // Only a real outstanding filter navigation blocks another one: a queued
    // search draft is superseded by the view change instead of blocking it.
    if (getPendingKind() === 'filter') {
      return;
    }

    // Shared ownership: this cancels the queued search synchronously and keeps
    // the committed query, clearing only the selection.
    requestNavigation({ view, selected: null }, 'filter');
  };

  // Derive KPIs from data
  const kpis = useMemo(() => {
    const pending = requests.filter(r => r.status === 'pending' && !r.isResubmission).length;
    const needsInfo = requests.filter(r => r.status === 'needs_info').length;
    const resubmitted = requests.filter(r => r.isResubmission && r.status === 'pending').length;
    const approved = requests.filter(r => r.status === 'succeeded').length;
    return { pending, needsInfo, resubmitted, approved };
  }, [requests]);

  const submitDecision = useCashDecision(t, () => {
    setActionDialogOpen(false);
    router.refresh();
  });
  const initiateAction = (id: string, decision: 'approve' | 'reject' | 'needs_info') => {
    const request = requests.find(row => row.id === id);
    if (!request) return;
    setSelectedRequest(request);
    setPendingDecision(decision);
    setNote('');
    setActionDialogOpen(true);
  };

  const submitAction = async () => {
    if (!selectedRequest || !pendingDecision || isSubmitting) return;
    const requiresNote = pendingDecision !== 'approve';
    if (requiresNote && !note.trim()) {
      toast.error(t('toasts.note_required'));
      return;
    }
    setIsSubmitting(true);
    try {
      const { id, observedVersion } = selectedRequest;
      if (
        !(await submitDecision(
          id,
          observedVersion,
          pendingDecision,
          requiresNote ? note : undefined
        ))
      )
        return;
      trackOpsEvent({ surface: 'verification', action: pendingDecision, entityId: id });
      if (selectedAttemptId === id) handleCloseDetails();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendInvite = async (attemptId: string) => {
    const res = await resendActivationInviteAction({ attemptId });
    const toastKey = resendInviteToastKey(res);
    if (!toastKey) return;
    if (res.success) {
      toast.success(t(toastKey));
    } else if (toastKey === 'toasts.resend_invite_already_active') {
      toast.info(t(toastKey));
      setRequests(prev =>
        prev.map(r => (r.id === attemptId ? { ...r, memberActivationPending: false } : r))
      );
    } else toast.error(t(toastKey));
  };

  const handleDrawerActionComplete = () => {
    router.refresh();
  };

  return (
    <div className="grid min-w-0 gap-[var(--sp-3)]">
      {/* KPIs */}
      {initialParams.view === 'queue' && !readFailed && (
        <VerificationKpis
          pending={kpis.pending}
          needsInfo={kpis.needsInfo}
          resubmitted={kpis.resubmitted}
          approved={kpis.approved}
        />
      )}

      {/* Filters */}
      <VerificationFiltersBar
        view={initialParams.view}
        onViewChange={handleViewChange}
        searchQuery={searchQuery}
        onSearchChange={editDraft}
        isFilterPending={pendingKind === 'filter'}
        isBusy={isNavigationPending}
      />

      {/* Table */}
      <VerificationTableV2
        viewerRole={viewerRole}
        data={requests}
        historyMode={initialParams.view === 'history'}
        onViewDetails={handleSelect}
        readFailed={readFailed}
        onVerify={id => initiateAction(id, 'approve')}
        onAction={initiateAction}
        onResendInvite={handleResendInvite}
      />

      {/* Action Dialog */}
      <VerificationActionDialog
        open={actionDialogOpen}
        onOpenChange={setActionDialogOpen}
        pendingDecision={pendingDecision}
        note={note}
        onNoteChange={setNote}
        onSubmit={submitAction}
        isSubmitting={isSubmitting}
        attempt={
          selectedRequest && (
            <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 font-semibold">
              <span>
                {selectedRequest.firstName} {selectedRequest.lastName}
              </span>
              <AmountCell request={selectedRequest} />
            </p>
          )
        }
      />

      {/* Details Drawer */}
      <VerificationDetailsDrawer
        viewerRole={viewerRole}
        attemptId={selectedAttemptId}
        isOpen={!!selectedAttemptId}
        onClose={handleCloseDetails}
        onActionComplete={handleDrawerActionComplete}
      />
    </div>
  );
}
