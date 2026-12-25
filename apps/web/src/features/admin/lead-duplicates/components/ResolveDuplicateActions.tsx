'use client';

import { Button } from '@interdomestik/ui';
import { OfficeDecisionDialog } from '@/components/ops/OfficeDecisionDialog';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { resolveLeadDuplicateAction } from '../actions/lead-duplicates';
import type { DuplicateResolutionOutcome } from '../server/duplicate-resolution-constants';

export function ResolveDuplicateActions({
  referralId,
  leadName,
}: Readonly<{ referralId: string; leadName?: string }>) {
  const t = useTranslations('admin.leads.duplicates');
  const tActions = useTranslations('admin.leads.actions');
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [decision, setDecision] = useState<DuplicateResolutionOutcome | null>(null);

  const resolve = (outcome: DuplicateResolutionOutcome) => {
    if (isPending) return;
    startTransition(async () => {
      const result = await resolveLeadDuplicateAction({ referralId, outcome }).catch(() => null);
      if (!result) {
        // No answer came back: the review may be saved. Say so and show the current list.
        toast.error(t('toast_unconfirmed'));
        router.refresh();
      } else if (result.success) {
        toast.success(t('toast_resolved'));
        router.refresh();
      } else if (result.code === 'ALREADY_RESOLVED') {
        toast.error(t('toast_already_resolved'));
        router.refresh();
      } else {
        toast.error(t('toast_error'));
      }
      setDecision(null);
    });
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        disabled={isPending}
        onClick={() => setDecision('kept_existing')}
        className="min-h-11"
        data-testid={`duplicate-keep-${referralId}`}
      >
        {t('keep_existing')}
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={isPending}
        onClick={() => setDecision('dismissed')}
        className="min-h-11"
        data-testid={`duplicate-dismiss-${referralId}`}
      >
        {t('dismiss')}
      </Button>
      {decision && (
        <OfficeDecisionDialog
          open
          title={t(decision === 'kept_existing' ? 'keep_existing' : 'dismiss')}
          description={t(decision === 'kept_existing' ? 'keep_consequence' : 'dismiss_consequence')}
          cancelLabel={tActions('cancel')}
          confirmLabel={t(decision === 'kept_existing' ? 'keep_existing' : 'dismiss')}
          pending={isPending}
          onConfirm={() => resolve(decision)}
          onClose={() => setDecision(null)}
          confirmTestId="duplicate-confirm-decision"
        >
          {leadName && <p className="text-sm font-medium">{leadName}</p>}
        </OfficeDecisionDialog>
      )}
    </div>
  );
}
