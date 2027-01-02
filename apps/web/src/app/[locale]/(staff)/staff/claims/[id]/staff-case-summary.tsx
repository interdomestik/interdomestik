import { formatPilotDate } from '@/lib/utils/date';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import type { getTranslations } from 'next-intl/server';
import { Check, CircleX, Clock, FileText, Search, type LucideIcon } from 'lucide-react';
import styles from './staff-case-summary.module.css';

export type StaffCaseTranslations = Awaited<
  ReturnType<typeof getTranslations<'agent-claims.claims'>>
>;

export function StaffCaseTurn({
  turn,
  assignee,
  deadline,
  hideDeadline = false,
  locale,
  t,
}: Readonly<{
  turn: { label: string; icon: LucideIcon };
  assignee?: string | null;
  deadline: { label: string; dueAt: string; late: boolean } | null | undefined;
  hideDeadline?: boolean;
  locale: string;
  t: StaffCaseTranslations;
}>) {
  return (
    <div className={`${styles.panel} ${styles.facts}`} data-testid="staff-case-turn">
      <dl>
        <div>
          <dt>{t('details.picture.turn')}</dt>
          <dd className={styles.pill}>
            <turn.icon aria-hidden="true" />
            {turn.label}
          </dd>
        </div>
        {assignee && (
          <div className={styles.assignee}>
            <dt>{t('staff_actions.assignment.current_assignee')}</dt>
            <dd>{assignee}</dd>
          </div>
        )}
        {deadline && (
          <div data-testid="staff-claim-deadline">
            <dt>{deadline.label}</dt>
            <dd className={styles.due}>
              <span className={styles.pill} data-tone={deadline.late ? 'late' : undefined}>
                <Clock aria-hidden="true" />
                {t(deadline.late ? 'staff_queue.picture.late' : 'details.picture.valid')}
              </span>
              <time dateTime={deadline.dueAt}>{formatPilotDate(deadline.dueAt, locale, '')}</time>
            </dd>
          </div>
        )}
      </dl>
      {!hideDeadline && !deadline && (
        <p data-testid="staff-claim-deadline">
          {t(deadline === null ? 'details.picture.read_failed' : 'details.picture.no_deadline')}
        </p>
      )}
    </div>
  );
}

export function StaffCaseDocuments({
  requests,
  documents,
  t,
}: Readonly<{
  requests: readonly PublicInformationRequest[] | null;
  documents: ReadonlyArray<{ id: string; name: string }> | null;
  t: StaffCaseTranslations;
}>) {
  const items = (requests ?? []).flatMap(request => request.evidence);
  const missing = requests?.find(
    request => request.status === 'open' && request.evidence.length === 0
  );
  const acceptedRequest = requests?.find(request => request.fulfilledDocumentId);
  const accepted = acceptedRequest?.evidence.find(
    item => item.documentId === acceptedRequest.fulfilledDocumentId
  );
  const review = requests?.find(request => request.status === 'open' && request.evidence.length)
    ?.evidence[0];
  const evidenceIds = new Set(items.map(item => item.documentId));
  const uploaded = documents?.find(item => !evidenceIds.has(item.id));
  const summary = [
    {
      label: 'details.picture.missing',
      name: missing?.requestedInformation,
      icon: CircleX,
      kind: 'missing',
    },
    {
      label: 'details.picture.accepted',
      name: accepted?.documentName,
      icon: Check,
      kind: 'accepted',
    },
    { label: 'details.picture.review', name: review?.documentName, icon: Search, kind: 'review' },
    { label: 'details.picture.uploaded', name: uploaded?.name, icon: FileText, kind: 'uploaded' },
  ] as const;
  const visible = summary.filter(item => item.name).slice(0, 3);
  return (
    <section className={styles.panel} data-testid="staff-case-document-summary">
      <h2 className={styles.heading}>{t('details.picture.documents')}</h2>
      {(requests === null || documents === null) && (
        <output className="block">{t('details.picture.read_failed')}</output>
      )}
      {visible.length > 0 && (
        <ul className={styles.documents}>
          {visible.map(item => (
            <li key={item.kind} data-kind={item.kind}>
              <item.icon aria-hidden="true" />
              <strong>{t(item.label)}</strong>
              <span>{item.name}</span>
            </li>
          ))}
        </ul>
      )}
      {visible.length === 0 && requests !== null && documents !== null && (
        <p>{t('details.picture.no_documents')}</p>
      )}
    </section>
  );
}

export function StaffCaseNote({ note, t }: Readonly<{ note: string; t: StaffCaseTranslations }>) {
  return (
    <section className={styles.panel} data-testid="staff-case-note-summary">
      <h2 className={styles.pill}>
        <FileText aria-hidden="true" />
        {t('details.picture.note')}
      </h2>
      <p className={styles.note}>{note}</p>
    </section>
  );
}
