'use client';

import { useId, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button } from '@interdomestik/ui';

import {
  loadOfficeAgentContactRequests,
  requestAgentContact,
} from '@/actions/office-agent-contact';
import type { OfficeContactRow } from '@/actions/office-agent-contact.projection';
import { formatPilotDateTime, toPilotDateTimeAttribute } from '@/lib/utils/date';

import { useContactPanelState, type ContactPanelSnapshot } from './contact-panel-state';

export function OfficeContactPanel({
  caseId,
  initial,
}: Readonly<{
  caseId: string;
  initial: ContactPanelSnapshot<OfficeContactRow>;
}>) {
  const heading = useId();
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('agent-claims.claims.officeContact');
  const attempt = useRef<string | null>(null);
  const panel = useContactPanelState(initial, cursor =>
    loadOfficeAgentContactRequests({ caseId, ...(cursor ? { cursor } : {}) })
  );

  function create() {
    return panel.run(async () => {
      attempt.current ??= crypto.randomUUID();
      const result = await requestAgentContact({ caseId, createKey: attempt.current });
      if (!result.success) {
        panel.setFeedback('failed');
        if (result.code === 'NOT_FOUND') await panel.read();
        return;
      }
      attempt.current = null;
      panel.setFeedback('saved');
      await panel.read();
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby={heading}
      aria-busy={panel.busy}
      className="space-y-3 rounded-lg border bg-card p-4"
      data-testid="office-agent-contact-panel"
    >
      <h3 className="font-semibold" id={heading}>
        {t('title')}
      </h3>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={panel.busy || !panel.page} onClick={() => void create()}>
          {t('create')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={panel.busy}
          onClick={() => void panel.run(() => panel.read())}
        >
          {t('refresh')}
        </Button>
      </div>
      {panel.feedback === 'failed' && <p role="alert">{t('failed')}</p>}
      {panel.feedback && panel.feedback !== 'failed' && (
        <output className="block">{t(panel.feedback)}</output>
      )}
      {!panel.page ? <p role="alert">{t('loadFailed')}</p> : null}
      {panel.page?.requests.length === 0 ? <output className="block">{t('empty')}</output> : null}
      {panel.page?.requests.length ? (
        <ul className="divide-y rounded-md border">
          {panel.page.requests.map(request => {
            const date = request.completedAt ?? request.createdAt;
            return (
              <li
                key={request.id}
                className="space-y-1 p-3 text-sm"
                data-testid="office-agent-contact-row"
              >
                <strong>{t(`status.${request.status}`)}</strong>
                <time
                  className="mx-2 text-muted-foreground"
                  dateTime={toPilotDateTimeAttribute(date)}
                >
                  {formatPilotDateTime(date, locale, '')}
                </time>
                {request.note ? <p className="break-words">{request.note}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {panel.page?.nextCursor ? (
        <Button
          type="button"
          variant="outline"
          disabled={panel.busy}
          onClick={() => void panel.run(() => panel.read(panel.page?.nextCursor ?? undefined))}
        >
          {t('more')}
        </Button>
      ) : null}
    </section>
  );
}
