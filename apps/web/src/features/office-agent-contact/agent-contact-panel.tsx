'use client';

import { useId, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button, Label, Textarea } from '@interdomestik/ui';

import {
  loadAgentContactRequests,
  recordAgentContactOutcome,
} from '@/actions/office-agent-contact';
import type { AgentContactRow } from '@/actions/office-agent-contact.projection';

import { useContactPanelState, type ContactPanelSnapshot } from './contact-panel-state';

export function AgentContactPanel({
  initial,
}: Readonly<{ initial: ContactPanelSnapshot<AgentContactRow> }>) {
  const heading = useId();
  const router = useRouter();
  const t = useTranslations('agent.workspace.contactRequests');
  const panel = useContactPanelState(initial, cursor =>
    loadAgentContactRequests(cursor ? { cursor } : {})
  );

  function submit(event: FormEvent<HTMLFormElement>, request: AgentContactRow) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const outcome = data.get('outcome');
    const note = data.get('note');
    if ((outcome !== 'contacted' && outcome !== 'not_found') || typeof note !== 'string') {
      return;
    }
    return panel.run(async () => {
      const result = await recordAgentContactOutcome({ requestId: request.id, outcome, note });
      if (!result.success) {
        panel.setFeedback('failed');
        if (result.code === 'NOT_FOUND') await panel.read();
        return;
      }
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
      data-testid="agent-contact-request-panel"
    >
      <h2 className="font-semibold" id={heading}>
        {t('title')}
      </h2>
      <Button
        type="button"
        variant="outline"
        disabled={panel.busy}
        onClick={() => void panel.run(() => panel.read())}
      >
        {t('refresh')}
      </Button>
      {panel.feedback === 'failed' && <p role="alert">{t('failed')}</p>}
      {panel.feedback && panel.feedback !== 'failed' && (
        <output className="block">{t(panel.feedback)}</output>
      )}
      {!panel.page ? <p role="alert">{t('loadFailed')}</p> : null}
      {panel.page?.requests.length === 0 ? <output className="block">{t('empty')}</output> : null}
      {panel.page?.requests.length ? (
        <ul className="divide-y rounded-md border">
          {panel.page.requests.map((request, index) => {
            const outcomeId = `${heading}-${index}-outcome`;
            const noteId = `${heading}-${index}-note`;
            return (
              <li
                key={request.id}
                className="space-y-3 p-3"
                data-testid="agent-contact-request-row"
              >
                <div className="break-words">
                  <h3 className="font-semibold">{request.name}</h3>
                  <p className="text-sm">{request.email}</p>
                  <p className="text-sm text-muted-foreground">{t('reason')}</p>
                </div>
                <form className="grid gap-2" onSubmit={event => void submit(event, request)}>
                  <Label htmlFor={outcomeId}>{t('outcome')}</Label>
                  <select
                    id={outcomeId}
                    className="min-h-10 rounded-md border bg-background px-3 py-2"
                    name="outcome"
                    defaultValue=""
                    disabled={panel.busy}
                    required
                  >
                    <option value="" disabled>
                      {t('chooseOutcome')}
                    </option>
                    <option value="contacted">{t('contacted')}</option>
                    <option value="not_found">{t('notFound')}</option>
                  </select>
                  <Label htmlFor={noteId}>{t('note')}</Label>
                  <Textarea
                    id={noteId}
                    name="note"
                    rows={2}
                    maxLength={240}
                    disabled={panel.busy}
                    required
                  />
                  <Button type="submit" className="w-fit" disabled={panel.busy}>
                    {t('submit')}
                  </Button>
                </form>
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
