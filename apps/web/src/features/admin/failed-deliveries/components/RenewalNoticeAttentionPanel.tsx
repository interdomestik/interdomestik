'use client';

import type { readRenewalNoticeAttention } from '@/actions/renewal-notice-attention';
import { Link } from '@/i18n/routing';
import { formatPilotDate } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import { Button } from '@interdomestik/ui';
import {
  BriefcaseBusiness,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CirclePause,
  CircleX,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import {
  readRenewalNoticePanel,
  type NoticePanelData,
  type NoticePanelResult,
} from './renewal-notice-attention-result';
import styles from './renewal-notice-attention.module.css';

type Notice = NoticePanelData['rows'][number];
type DeliveryCopy = ReturnType<typeof useTranslations<'admin.failedDeliveries'>>;
type ServerNoticeSnapshot = Readonly<{ result: NoticePanelResult }>;
type PanelSnapshot = {
  initial: ServerNoticeSnapshot;
  retry: null | 'pending' | { result: NoticePanelResult };
};

const signs = {
  office: BriefcaseBusiness,
  held: CirclePause,
  failed: CircleX,
  error: CircleAlert,
  empty: CircleCheck,
};

function Sign({ kind, text }: Readonly<{ kind: keyof typeof signs; text: string }>) {
  const Icon = signs[kind];
  return (
    <span className={styles.sign} data-kind={kind}>
      <Icon aria-hidden="true" />
      {text}
    </span>
  );
}

function NoticeArt() {
  return (
    <svg aria-hidden="true" className={styles.art} viewBox="0 0 126 92" fill="none">
      <ellipse cx="62" cy="49" rx="59" ry="36" fill="hsl(var(--primary-mark))" />
      <ellipse cx="63" cy="81" rx="50" ry="3.5" fill="hsl(var(--primary) / .18)" />
      <circle cx="87" cy="28" r="23" fill="hsl(var(--warning-soft))" />
      <path d="M7 67Q30 44 61 66T119 55Q112 86 60 85T7 67" fill="hsl(var(--success-border))" />
      <g
        stroke="hsl(var(--primary-hover))"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="21" y="19" width="74" height="56" rx="6" fill="hsl(var(--card))" />
        <path d="M38 13h39v13H38z" fill="hsl(var(--primary) / .45)" />
        <path d="m33 41 4 4 8-10m-12 23 4 4 8-10m9-12h21M54 57h12" />
        <path d="m73 65 29-36 9 8-30 36-13 4z" fill="hsl(var(--primary) / .7)" />
        <path d="m73 65 8 8m15-37 9 8" stroke="hsl(var(--card))" />
      </g>
    </svg>
  );
}

function NoticeRow({ notice, t }: Readonly<{ notice: Notice; t: DeliveryCopy }>) {
  const locale = useLocale();
  const more = useTranslations('dashboard.member_assistance.bottomNav');
  const users = useTranslations('admin.users_table');
  return (
    <li className={styles.row} data-testid="renewal-notice-row">
      <details>
        <summary className={styles.summary}>
          <Sign kind={notice.kind} text={t(`renewalNotices.${notice.kind}`)} />
          <span className={styles.person}>
            {notice.name ?? notice.company ?? t('causes.recipient_ineligible')}
            {notice.name && notice.company && <span>{notice.company}</span>}
            {notice.name && notice.profileHref === null && (
              <span>{t('renewalNotices.noAccount')}</span>
            )}
          </span>
          <span className={styles.coverage}>
            {t('renewalNotices.periodEnd')}
            <time dateTime={notice.periodEnd}>{formatPilotDate(notice.periodEnd, locale, '')}</time>
          </span>
          <span className={styles.more}>
            <span className="sr-only">{more('more')}</span>
            <ChevronRight aria-hidden="true" size={16} />
          </span>
        </summary>
        <div className={styles.facts}>
          <p>
            {t(
              notice.kind === 'held' ? 'renewalNotices.heldMeaning' : 'renewalNotices.failedMeaning'
            )}
          </p>
          <dl>
            <dt>{t('columns.attempts')}</dt>
            <dd>{formatNumber(notice.attempts, locale)}</dd>
          </dl>
        </div>
      </details>
      {notice.profileHref && (
        <Link className={styles.profile} href={notice.profileHref} prefetch={false}>
          {users('view_profile')}
          <span className="sr-only"> · {notice.name}</span>
        </Link>
      )}
    </li>
  );
}

function NoticeCounts({ data, t }: Readonly<{ data: NoticePanelData; t: DeliveryCopy }>) {
  const locale = useLocale();
  const held = data.rows.filter(row => row.kind === 'held').length;
  const failed = data.rows.length - held;
  return (
    <div className={styles.counts}>
      <Sign kind="held" text={`${formatNumber(held, locale)} ${t('renewalNotices.held')}`} />
      {failed > 0 && (
        <Sign
          kind="failed"
          text={`${formatNumber(failed, locale)} ${t('renewalNotices.failed')}`}
        />
      )}
    </div>
  );
}

function compareNotices(a: Notice, b: Notice) {
  if (a.kind !== b.kind) return a.kind === 'held' ? -1 : 1;
  return a.periodEnd.localeCompare(b.periodEnd);
}

/**
 * The display data holds no notice id on purpose: a row is known by what it shows. Rows that show
 * exactly the same are interchangeable; when one of them goes, an opened one may close.
 */
function keyedNotices(rows: readonly Notice[]) {
  const copies = new Map<string, number>();
  return [...rows].sort(compareNotices).map(notice => {
    const content = JSON.stringify(notice);
    const copy = (copies.get(content) ?? 0) + 1;
    copies.set(content, copy);
    return { key: `${content}#${copy}`, notice };
  });
}

/** Renders only the display data and profile links prepared by the server. */
export function RenewalNoticeAttentionPanel({
  initial,
  readAction,
}: Readonly<{
  initial: ServerNoticeSnapshot;
  readAction: typeof readRenewalNoticeAttention;
}>) {
  const t = useTranslations('admin.failedDeliveries');
  const common = useTranslations('common');
  const [snapshot, setSnapshot] = useState<PanelSnapshot>({ initial, retry: null });
  // A new server snapshot invalidates both a retry's answer and its pending state.
  const current = snapshot.initial === initial ? snapshot : { initial, retry: null };
  if (current !== snapshot) setSnapshot(current);
  const pending = current.retry === 'pending';
  const answer = typeof current.retry === 'object' ? current.retry?.result : undefined;
  const result = answer ?? initial.result;
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (typeof answer === 'object') heading.current?.focus();
  }, [answer]);

  async function retry() {
    if (pending) return;
    const request: PanelSnapshot = { initial, retry: 'pending' };
    setSnapshot(request);
    const read = await readRenewalNoticePanel(readAction);
    setSnapshot(latest => (latest === request ? { initial, retry: { result: read } } : latest));
  }

  if (result === 'denied') return null;
  const error = result === 'error';
  const hasRows = !error && result.rows.length > 0;
  let sign: 'office' | 'empty' | 'error' = 'office';
  if (error) sign = 'error';
  else if (!hasRows) sign = 'empty';

  return (
    <section
      className={styles.panel}
      aria-labelledby={headingId}
      data-testid="renewal-notice-panel"
    >
      <div className={styles.hero}>
        <div>
          <Sign kind={sign} text={t(`renewalNotices.${sign}`)} />
          <h2 id={headingId} ref={heading} tabIndex={-1}>
            {t('renewalNotices.title')}
          </h2>
          {hasRows && <NoticeCounts data={result} t={t} />}
          {error && (
            <>
              <p className={styles.muted}>{t('load_error')}</p>
              <Button
                className={styles.retry}
                type="button"
                aria-disabled={pending}
                onClick={() => void retry()}
              >
                {pending ? common('loading') : t('retry')}
              </Button>
              <output className="sr-only">{pending && common('loading')}</output>
            </>
          )}
        </div>
        <NoticeArt />
      </div>
      {hasRows && (
        <ul className={styles.rows}>
          {keyedNotices(result.rows).map(({ key, notice }) => (
            <NoticeRow key={key} notice={notice} t={t} />
          ))}
        </ul>
      )}
      {!error && result.hasMore && (
        <p className={styles.overflow}>{t('renewalNotices.overflow')}</p>
      )}
    </section>
  );
}
