'use client';

import { redriveNotificationDelivery } from '@/actions/notification-deliveries';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { useReportRedrive } from './RedriveResults';

/** "Send again": the action takes only the delivery id; the result goes to the screen's live region. */
export function RedriveDeliveryButton({ id }: Readonly<{ id: string }>) {
  const t = useTranslations('admin.failedDeliveries');
  const router = useRouter();
  const report = useReportRedrive();
  const [isPending, startTransition] = useTransition();

  const redrive = () => {
    startTransition(async () => {
      // A transport failure (rejected action) reads as the same recoverable error as a refusal.
      const result = await redriveNotificationDelivery({ id }).catch(() => null);
      const conflict = !result?.success && /conflict/i.test(result?.code ?? '');
      const failureOutcome = conflict ? 'conflict' : 'error';
      report(result?.success ? 'sent' : failureOutcome);
      if (result?.success || conflict) router.refresh();
    });
  };

  return (
    <Button
      size="sm"
      variant="outline"
      disabled={isPending}
      aria-busy={isPending}
      onClick={redrive}
      data-testid={`failed-delivery-redrive-${id}`}
    >
      {isPending ? t('sending') : t('send_again')}
    </Button>
  );
}
