'use client';

import { redriveNotificationDelivery } from '@/actions/notification-deliveries';
import { OfficeDecisionDialog } from '@/components/ops/OfficeDecisionDialog';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';

import { useReportRedrive } from './RedriveResults';

/** "Send again": the action takes only the delivery id; the result goes to the screen's live region. */
export function RedriveDeliveryButton({
  id,
  messageContext,
}: Readonly<{ id: string; messageContext?: ReactNode }>) {
  const t = useTranslations('admin.failedDeliveries');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const report = useReportRedrive();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);

  const redrive = () => {
    if (isPending) return;
    startTransition(async () => {
      const result = await redriveNotificationDelivery({ id }).catch(() => null);
      setOpen(false);
      if (!result) {
        // No answer came back: the message may be queued. Say so and show the current list.
        report('unconfirmed');
        router.refresh();
        return;
      }
      const conflict = !result.success && /conflict/i.test(result.code ?? '');
      const failureOutcome = conflict ? 'conflict' : 'error';
      report(result.success ? 'sent' : failureOutcome);
      if (result.success || conflict) router.refresh();
    });
  };

  return (
    <>
      <Button
        className="min-h-11 whitespace-normal"
        variant="outline"
        disabled={isPending}
        aria-busy={isPending}
        onClick={() => setOpen(true)}
        data-testid={`failed-delivery-redrive-${id}`}
      >
        {isPending ? t('sending') : t('send_again')}
      </Button>
      <OfficeDecisionDialog
        appearance="office"
        open={open}
        title={t('send_again')}
        description={t('redrive_consequence')}
        cancelLabel={tCommon('cancel')}
        confirmLabel={t(isPending ? 'sending' : 'send_again')}
        pending={isPending}
        onConfirm={redrive}
        onClose={() => setOpen(false)}
        confirmTestId="failed-delivery-confirm-redrive"
      >
        {messageContext}
      </OfficeDecisionDialog>
    </>
  );
}
