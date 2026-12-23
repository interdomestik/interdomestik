import type * as Member from '@interdomestik/domain-member';
import { Row, RowList } from '@interdomestik/ui';

import type { CaseSummaryLabels } from '@/components/dashboard/case-summary/accident-case-summary';
import { renderCaseSummary } from '@/components/dashboard/case-summary/case-kind-registry';
import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatPilotDate } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';

import { isOpenCase } from './member-case-focus';
import { memberCaseHref } from './member-case-href';
import styles from './member-home.module.css';
import { actionBucket, newCasePath } from './member-new-case-path';
import { MemberPortalRegionBoundary as Boundary } from './member-portal-region-boundary';
import type { MemberPortalRegionCopy } from './member-portal-region-boundary';
import type { MemberTurnResult } from './member-turn-region';

type ActionCopy = Readonly<{ label: string; warning: string | null }>;
type HomeText =
  | 'all_cases'
  | 'calm_lead'
  | 'draft_hint'
  | 'greeting'
  | 'help_hint'
  | 'help_label'
  | 'kept'
  | 'membership_error'
  | 'none'
  | 'open_case'
  | 'open_cases'
  | 'open_membership'
  | 'several'
  | 'several_hint'
  | 'start_hint'
  | 'total';
export type MemberPortalCopy = Readonly<{
  actions: Record<Member.MembershipLifecycleBucket, ActionCopy>;
  caseLabels: (summary: Member.CaseSummary) => CaseSummaryLabels;
  disclaimer: string;
  home: Readonly<Record<HomeText, string>>;
  navigation: Readonly<Record<'helpNow' | 'membership', string>>;
  membershipStatus: Readonly<{
    periodEnded: string;
    periodEnds: string;
    retry: string;
    statuses: Record<Member.MembershipLifecycleBucket, string>;
  }>;
  regions: Readonly<{
    actions: Readonly<{ label: string }>;
    case: MemberPortalRegionCopy & Readonly<{ label: string }>;
  }>;
  title: string;
  /** "Your turn", as over the task. */
  turn: string;
}>;

type CaseProps = Readonly<{
  copy: MemberPortalCopy;
  locale: AppLocale;
  promise: Promise<Member.CaseSummary[] | null>;
  turnPromise: Promise<MemberTurnResult>;
}>;
type ActionProps = CaseProps &
  Readonly<{
    canDraft: boolean;
    membershipPromise: Promise<Member.MemberPortalMembership | null>;
  }>;

/** The home shows the first cases; the list of cases has them all. */
const SHOWN = 3;

export async function PortalCasesRegion({ copy, locale, promise, turnPromise }: CaseProps) {
  const [summaries, turn] = await Promise.all([promise.catch(() => null), turnPromise]);
  const request = turn.ok ? turn.request : null;
  if (!summaries)
    // Without a request the failed read already stands in the place of the task.
    return request ? (
      <Boundary
        copy={copy.regions.case}
        headingLevel={3}
        kept={copy.home.kept}
        locale={locale}
        retry={copy.membershipStatus.retry}
        state="error"
      />
    ) : null;
  if (summaries.length === 0) return null;

  const rows = summaries.map((summary, index) => {
    const labels = copy.caseLabels(summary);
    const place = summary.occurredAt
      ? formatPilotDate(summary.occurredAt, locale, '')
      : formatNumber(index + 1, locale);
    const isTurn = summary.nextStep === 'member_action' || summary.id === request?.claimId;
    const row = {
      detail: isTurn ? `${labels.statusValue} · ${copy.turn}` : labels.statusValue,
      href: memberCaseHref(summary.id),
      linkAs: Link,
      summary,
      title:
        summary.title?.trim() ||
        summary.reference?.trim() ||
        `${labels.referenceFallback} · ${place}`,
    };
    if (isTurn) return { rank: 0, row };
    return { rank: isOpenCase(summary) ? 1 : 2, row };
  });
  // The member's turn first, then what is open; otherwise the order of the list.
  const shown = [...rows].sort((a, b) => a.rank - b.rank).slice(0, SHOWN);
  return (
    <>
      <h2 className="type-label">{copy.regions.case.label}</h2>
      <RowList>
        {shown.map(({ row }) => renderCaseSummary(row))}
        {rows.length > SHOWN && (
          <Row
            title={copy.home.all_cases}
            detail={`${copy.home.total}: ${formatNumber(rows.length, locale)}`}
            href="/member/claims"
            linkAs={Link}
          />
        )}
      </RowList>
    </>
  );
}

/** "Start a case" beside the list. With nothing open it is the main button of the task instead. */
export async function PortalActionsRegion(props: ActionProps) {
  const { canDraft, copy, locale, membershipPromise, promise, turnPromise } = props;
  const [summaries, turn, membership] = await Promise.all([
    promise.catch(() => null),
    turnPromise,
    membershipPromise.catch(() => null),
  ]);
  if (!membership) return null;
  const isCalm = turn.ok && !turn.request && summaries !== null && !summaries.some(isOpenCase);
  const grantsAccess = membership.grantsNewCaseAccess;
  const path = newCasePath(grantsAccess, canDraft);
  if (isCalm || path === 'membership') return null;
  return (
    <section
      aria-label={copy.regions.actions.label}
      className={styles.start}
      data-testid="member-start"
    >
      <RowList>
        <Row
          title={copy.actions[actionBucket(membership)].label}
          detail={grantsAccess ? copy.home.start_hint : copy.home.draft_hint}
          href={`/${locale}/member/${path}`}
        />
      </RowList>
    </section>
  );
}
