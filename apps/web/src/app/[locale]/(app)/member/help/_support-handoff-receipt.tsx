import { MemberNextStep } from '@/features/member/claims/components/member-next-step';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';
import type { MemberSupportHandoffReceipt } from '@interdomestik/domain-claims/support-handoffs/receipt';
import { Button, Card, StateBlock, Status } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

import styles from './member-help.module.css';

function receiptState({ answered, closed }: MemberSupportHandoffReceipt) {
  if (closed) return { label: 'turn.closed', tone: 'done' } as const;
  if (answered) return { label: 'help.answered', tone: 'turn' } as const;
  return { label: 'turn.office', tone: 'waiting' } as const;
}

/** "Received, the office's turn": only for a message that the server has stored. */
export function SupportHandoffReceipt({
  caseHref,
  locale,
  receipt,
}: Readonly<{ caseHref?: string; locale: string; receipt: MemberSupportHandoffReceipt }>) {
  const t = useTranslations('claims.memberCase');
  const { label, tone } = receiptState(receipt);
  return (
    <section
      aria-labelledby="member-help-received"
      className={styles.receipt}
      data-testid="member-support-handoff-created"
    >
      {/* A heading may not stand inside <output>, so each of the two parts announces itself. */}
      <div className={styles.receiptHead}>
        <h2 id="member-help-received">
          <output>{t('help.received')}</output>
        </h2>
        <output className="flex">
          <Status tone={tone}>{t(label)}</Status>
        </output>
      </div>
      {receipt.answered || receipt.closed ? null : (
        <MemberNextStep
          label={t('next.label')}
          facts={[
            { term: t('next.who'), value: t('who.office') },
            { term: t('next.what'), value: t('help.officeReads') },
            { term: t('next.until'), value: t('request.officeHours') },
          ]}
        />
      )}
      <Card>
        <dl className={styles.facts}>
          <div>
            <dt>{t('help.receivedAt')}</dt>
            <dd>
              <time dateTime={receipt.createdAt} data-testid="member-support-handoff-created-at">
                {formatPilotDateTime(receipt.createdAt, locale, '')}
              </time>
            </dd>
          </div>
          <div>
            <dt>{receipt.subject}</dt>
            <dd className={styles.message}>{receipt.message}</dd>
          </div>
        </dl>
      </Card>
      {caseHref ? (
        <Button asChild size="xl">
          <Link href={caseHref}>{t('received.openCase')}</Link>
        </Button>
      ) : null}
      <Button asChild size="xl" variant="outline">
        <Link href="/member/help">{t('help.another')}</Link>
      </Button>
    </section>
  );
}

/** The message was sent, but its confirmation cannot be read now. */
export function SupportHandoffReceiptUnread({ retryHref }: Readonly<{ retryHref: string }>) {
  const t = useTranslations('claims.memberCase');
  return (
    <div data-testid="member-support-handoff-unread">
      <StateBlock
        kind="error"
        title={t('received.readError')}
        description={t('help.unreadHint')}
        action={
          <Button asChild>
            {/* A full load: it asks the server again. */}
            <a href={retryHref}>{t('received.retry')}</a>
          </Button>
        }
      />
    </div>
  );
}
