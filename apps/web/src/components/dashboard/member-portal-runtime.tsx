import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import type * as Member from '@interdomestik/domain-member';
import { Row, RowList } from '@interdomestik/ui';

import type { CaseSummaryLabels } from '@/components/dashboard/case-summary/accident-case-summary';
import { renderCaseSummary } from '@/components/dashboard/case-summary/case-kind-registry';
import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatPilotDate, formatPilotDateTime } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';

import { caseRank, HOME_CASE_LIMIT, isOpenCase } from './member-home-case';
import { memberCaseHref } from './member-case-href';
import { actionBucket, newCasePath } from './member-new-case-path';
import { MemberPortalRegionBoundary as Boundary } from './member-portal-region-boundary';
import type { MemberPortalRegionCopy } from './member-portal-region-boundary';
import type { MemberTurnResult } from './member-turn-region';

type ActionCopy = Readonly<{ label: string; warning: string | null }>;
type HomeText =
  | 'add_photo'
  | 'all_cases'
  | 'chassis_hint'
  | 'chassis_missing'
  | 'check_phase'
  | 'calm_lead'
  | 'draft_hint'
  | 'greeting'
  | 'help_hint'
  | 'help_label'
  | 'kept'
  | 'membership_error'
  | 'more'
  | 'my_cases'
  | 'none'
  | 'office_assessment'
  | 'open_case'
  | 'open_cases'
  | 'open_membership'
  | 'quick_access'
  | 'quiet'
  | 'report_accident'
  | 'several'
  | 'several_hint'
  | 'start_hint'
  | 'total'
  | 'view_progress'
  | 'your_turn';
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

  const waiting = new Set(request?.waitingClaimIds);
  const otherTurn = turn.ok ? 'office' : null;
  const names = summaries.map(({ title }) => title?.trim() ?? '');
  const uses = new Map<string, number>();
  for (const name of names) uses.set(name, (uses.get(name) ?? 0) + 1);
  const rows = summaries.map((summary, index) => {
    const labels = copy.caseLabels(summary);
    const place = summary.occurredAt
      ? formatPilotDate(summary.occurredAt, locale, '')
      : formatNumber(index + 1, locale);
    const isTurn = summary.nextStep === 'member_action' || waiting.has(summary.id);
    const name = names[index] ?? '';
    const reference = summary.reference?.trim();
    // Two cases can have the same name: the reference tells them apart, or else the time.
    const time = summary.occurredAt && formatPilotDateTime(summary.occurredAt, locale, '');
    const isNameShared = (uses.get(name) ?? 0) > 1;
    const mark = name ? reference || (isNameShared && (time || place)) : null;
    const row = {
      detail: (
        <>
          <CasePhase
            phase={casePhaseFromStatus(summary.status)}
            size="small"
            turn={isTurn ? 'you' : otherTurn}
          />
          {summary.status === 'submitted_to_airline' && (
            <span className="block">{labels.statusValue}</span>
          )}

          {/* A number that no longer fits goes to the next line as a whole. */}
          {mark && (
            <>
              {' '}
              <span className="inline-block">{mark}</span>
            </>
          )}
        </>
      ),
      href: memberCaseHref(summary.id),
      linkAs: Link,
      summary,
      title: name || reference || `${labels.referenceFallback} · ${place}`,
    };
    return { rank: caseRank(summary, waiting), row };
  });
  // The member's turn first, then what is open; otherwise the order of the list.
  const shown = [...rows].sort((a, b) => a.rank - b.rank).slice(0, HOME_CASE_LIMIT);
  return (
    <>
      <h2 className="type-label">{copy.regions.case.label}</h2>
      <RowList>
        {shown.map(({ row }) => renderCaseSummary(row))}
        {rows.length > HOME_CASE_LIMIT && (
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

/** Whether nothing is open. One read that finds something is enough; the other may still run. */
async function isNothingOpen({ promise, turnPromise }: Pick<CaseProps, 'promise' | 'turnPromise'>) {
  const cases = promise.then(
    summaries => summaries !== null && !summaries.some(isOpenCase),
    () => false
  );
  const turn = turnPromise.then(result => result.ok && !result.request);
  return (await Promise.race([cases, turn])) && (await cases) && (await turn);
}

/** "Start a case" beside the list. With nothing open it is the main button of the task instead. */
export async function PortalActionsRegion(props: ActionProps) {
  const { canDraft, copy, locale, membershipPromise } = props;
  const [isCalm, membership] = await Promise.all([
    isNothingOpen(props),
    membershipPromise.catch(() => null),
  ]);
  if (!membership) return null;
  const grantsAccess = membership.grantsNewCaseAccess;
  const path = newCasePath(grantsAccess, canDraft);
  if (isCalm) return null;
  const label = copy.actions[actionBucket(membership)].label;
  return (
    <section aria-label={copy.regions.actions.label} data-testid="member-start">
      <RowList>
        <Row
          // Without access and without drafts it says why no case can start.
          title={path === 'membership' ? copy.home.open_membership : label}
          detail={grantsAccess ? copy.home.start_hint : copy.home.draft_hint}
          href={`/${locale}/member/${path}`}
        />
      </RowList>
    </section>
  );
}
