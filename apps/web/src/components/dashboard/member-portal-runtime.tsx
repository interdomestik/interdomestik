import type * as Member from '@interdomestik/domain-member';
import { ArrowRight, TriangleAlert } from 'lucide-react';
import { getLocale } from 'next-intl/server';

import type { CaseSummaryLabels } from '@/components/dashboard/case-summary/accident-case-summary';
import { renderCaseSummary } from '@/components/dashboard/case-summary/case-kind-registry';
import type { AppLocale } from '@/i18n/locales';
import { formatPilotDate } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';

import { caseEntryLink } from './member-case-entry-link';
import styles from './member-rows.module.css';
import { newCasePath } from './member-new-case-path';
import { MemberPortalRegionBoundary as Boundary } from './member-portal-region-boundary';
import type { MemberPortalRegionCopy } from './member-portal-region-boundary';

type ActionCopy = Readonly<{ description: string; label: string; warning: string | null }>;
export type MemberPortalCopy = Readonly<{
  actions: Record<Member.MembershipLifecycleBucket, ActionCopy>;
  caseEntryLabel: string;
  caseLabels: (summary: Member.CaseSummary) => CaseSummaryLabels;
  description: string;
  disclaimer: string;
  home: Readonly<
    Record<
      | 'help_hint'
      | 'membership_error'
      | 'none'
      | 'open_case'
      | 'open_cases'
      | 'open_membership'
      | 'several'
      | 'several_hint'
      | 'start_hint',
      string
    >
  >;
  navigation: Readonly<Record<'helpNow' | 'membership', string>>;
  membershipStatus: Readonly<{
    accessAllowed: string;
    accessDenied: string;
    accessLabel: string;
    currentPeriodEndLabel: string;
    retry: string;
    statusLabel: string;
    statuses: Record<Member.MembershipLifecycleBucket, string>;
    unavailable: string;
  }>;
  referenceFallback: string;
  regions: Readonly<Record<'actions' | 'case' | 'updates', MemberPortalRegionCopy>>;
  status: (status: Member.CaseLifecycleStatus) => string;
  title: string;
  updates_item: Readonly<{ occurred: string; current_status: string }>;
}>;

type CaseProps = Readonly<{
  copy: MemberPortalCopy;
  promise: Promise<Member.CaseSummary[] | null>;
}>;
// prettier-ignore
type ActionProps = Readonly<{ canDraft: boolean; copy: MemberPortalCopy; locale: AppLocale; promise: Promise<Member.MemberPortalMembership | null> }>;
type UpdateProps = CaseProps & { locale: AppLocale };
export async function PortalCasesRegion({ copy, promise }: CaseProps) {
  const summaries = await promise.catch(() => null);
  if (!summaries)
    return (
      <Boundary
        action={{ href: '/member', label: copy.membershipStatus.retry }}
        copy={copy.regions.case}
        locale={await getLocale()}
        state="error"
      />
    );
  if (summaries.length === 0)
    return <Boundary copy={{ ...copy.regions.case, label: copy.home.none }} state="empty" />;
  const locale = await getLocale();
  return (
    <div>
      <h2 className={styles.groupTitle}>{copy.regions.case.label}</h2>
      {summaries.map((summary, index) => {
        const labels = {
          ...copy.caseLabels(summary),
          documentCountValue: formatNumber(summary.documentCount, locale) ?? undefined,
        };
        const reference = summary.reference?.trim() || summary.title?.trim();
        const referenceValue =
          reference ||
          `${labels.referenceFallback} · ${
            summary.occurredAt
              ? formatPilotDate(summary.occurredAt, locale, copy.membershipStatus.unavailable)
              : formatNumber(index + 1, locale)
          }`;
        const entry = caseEntryLink({
          id: summary.id,
          label: copy.caseEntryLabel,
          referenceValue,
        });
        return renderCaseSummary(summary, labels, entry, referenceValue);
      })}
    </div>
  );
}

export async function PortalActionsRegion({ canDraft, copy, locale, promise }: ActionProps) {
  const membership = await promise.catch(() => null);
  if (!membership)
    return (
      <Boundary
        action={{ href: '/member', label: copy.membershipStatus.retry }}
        copy={copy.regions.actions}
        locale={locale}
        state="error"
      />
    );
  const bucket = membership.bucket;
  const grantsAccess = membership.grantsNewCaseAccess;
  const action = copy.actions[membership.coverageEnded ? 'none' : bucket];
  const path = newCasePath(grantsAccess, canDraft);
  return (
    <div className={styles.linkRow}>
      <h2 className="sr-only">{copy.regions.actions.label}</h2>
      <a className={styles.rowAction} href={`/${locale}/member/${path}`}>
        {path === 'membership' ? copy.home.open_membership : action.label}
        <ArrowRight aria-hidden="true" />
      </a>
      {grantsAccess && !action.warning && <p>{copy.home.start_hint}</p>}
      {action.warning && (
        <p className={styles.warning}>
          <TriangleAlert aria-hidden="true" />
          {action.warning}
        </p>
      )}
    </div>
  );
}

export async function PortalUpdatesRegion({ copy, locale, promise }: UpdateProps) {
  const summaries = await promise.catch(() => null);
  if (!summaries)
    return (
      <Boundary
        action={{ href: '/member', label: copy.membershipStatus.retry }}
        copy={copy.regions.updates}
        locale={locale}
        state="error"
      />
    );
  const items = summaries.flatMap(summary =>
    summary.occurredAt
      ? [
          {
            dateLabel: formatPilotDate(
              summary.occurredAt,
              locale,
              copy.membershipStatus.unavailable
            ),
            dateTime: summary.occurredAt,
            id: summary.id,
            status: summary.status,
            title: summary.reference?.trim() || summary.title?.trim() || copy.referenceFallback,
          },
        ]
      : []
  );
  if (items.length === 0) return <Boundary copy={copy.regions.updates} state="empty" />;
  const { occurred, current_status: currentStatus } = copy.updates_item;

  return (
    <div>
      <h2 className={styles.groupTitle}>{copy.regions.updates.label}</h2>
      <ol aria-label={copy.regions.updates.label}>
        {items.map(item => (
          <li key={item.id}>
            <p>{item.title}</p>
            <dl className={styles.facts}>
              <div>
                <dt>{occurred}</dt>
                <dd>
                  <time dateTime={item.dateTime}>{item.dateLabel}</time>
                </dd>
              </div>
              <div>
                <dt>{currentStatus}</dt>
                <dd>{copy.status(item.status)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ol>
    </div>
  );
}
