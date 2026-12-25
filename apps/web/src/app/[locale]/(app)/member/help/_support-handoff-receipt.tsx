import { MemberNextStep } from '@/features/member/claims/components/member-next-step';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';
import type { MemberSupportHandoffReceipt } from '@interdomestik/domain-claims/support-handoffs/receipt';
import { Button, Card, StateBlock, Status } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

import styles from './member-help.module.css';

/** "Received, the office's turn": only for a message that the server has stored. */
export function SupportHandoffReceipt({
  caseHref,
  locale,
  receipt,
}: Readonly<{ caseHref?: string; locale: string; receipt: MemberSupportHandoffReceipt }>) {
  const t = useTranslations('claims.memberCase');
  return (
    <section
      aria-labelledby="member-help-received"
      className={styles.receipt}
      data-testid="member-support-handoff-created"
    >
      <div className={styles.receiptHead} role="status">
        <h2 id="member-help-received">{t('help.received')}</h2>
        <Status tone={receipt.answered ? 'turn' : 'waiting'}>
          {t(receipt.answered ? 'help.answered' : 'turn.office')}
        </Status>
      </div>
      {receipt.answered ? null : (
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
