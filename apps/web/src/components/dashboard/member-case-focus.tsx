import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { Suspense } from 'react';
import type * as Member from '@interdomestik/domain-member';
import { Button } from '@interdomestik/ui';
import { ArrowRight } from 'lucide-react';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';

import { memberCaseHref } from './member-case-href';
import { headlineClass } from './member-headline';
import styles from './member-home.module.css';
import { actionBucket, newCasePath } from './member-new-case-path';
import { MemberPortalRegionBoundary as Boundary } from './member-portal-region-boundary';
import type { MemberPortalCopy } from './member-portal-runtime';
import { MemberTurn, type MemberTurnCopy, type MemberTurnResult } from './member-turn-region';

type MembershipTask = Promise<Member.MemberPortalMembership | null>;
type Props = Readonly<{
  canDraft: boolean;
  copy: MemberPortalCopy;
  locale: AppLocale;
  membershipPromise: MembershipTask;
  promise: Promise<Member.CaseSummary[] | null>;
  turnCopy: MemberTurnCopy;
  turnPromise: Promise<MemberTurnResult>;
}>;

const CLOSED: ReadonlySet<Member.CaseLifecycleStatus> = new Set(['resolved', 'rejected']);
export const isOpenCase = ({ status }: Member.CaseSummary) => !CLOSED.has(status);

/**
 * The one thing that leads the page: an open document request, else the case that waits for the
 * member, the only open case or how many are open, else that nothing is open and how to start.
 */
export async function MemberCaseFocus(props: Props) {
  const { copy, locale, promise, turnCopy, turnPromise } = props;
  const turn = await turnPromise;
  if (turn.ok && turn.request) {
    const { request } = turn;
    const fallback = <p className={styles.eyebrow}>{turnCopy.title}</p>;
    return (
      <MemberTurn
        copy={turnCopy}
        locale={locale}
        request={request}
        phase={
          <Suspense fallback={fallback}>
            <RequestCasePhase claimId={request.claimId} promise={promise} fallback={fallback} />
          </Suspense>
        }
      />
    );
  }

  const summaries = await promise.catch(() => null);
  if (!turn.ok || !summaries)
    return (
      <Boundary
        copy={summaries ? turnCopy : copy.regions.case}
        kept={copy.home.kept}
        locale={locale}
        retry={copy.membershipStatus.retry}
        state="error"
      />
    );

  const open = summaries.filter(isOpenCase);
  const single =
    open.find(summary => summary.nextStep === 'member_action') ??
    (open.length === 1 ? open[0] : undefined);
  return (
    <div>
      <span hidden data-testid="member-turn-empty" />
      {single && <SingleCase copy={copy} summary={single} />}
      {!single && open.length > 0 && (
        <SeveralCases copy={copy} count={formatNumber(open.length, locale)} />
      )}
      {open.length === 0 && <NothingOpen {...props} />}
    </div>
  );
}

async function RequestCasePhase({
  claimId,
  promise,
  fallback,
}: Readonly<{ claimId: string; promise: Props['promise']; fallback: React.ReactNode }>) {
  const summaries = await promise.catch(() => null);
  const summary = summaries?.find(item => item.id === claimId);
  const phase = summary && casePhaseFromStatus(summary.status);
  return phase && phase !== 'draft' ? (
    <CasePhase phase={phase} turn="you" size="large" />
  ) : (
    fallback
  );
}

function SingleCase({
  copy,
  summary,
}: Readonly<{ copy: MemberPortalCopy; summary: Member.CaseSummary }>) {
  const labels = copy.caseLabels(summary);
  const href = memberCaseHref(summary.id);
  const phase = casePhaseFromStatus(summary.status);
  const turn = summary.nextStep === 'member_action' ? 'you' : 'office';
  const isRepeated = phase === 'court' && summary.nextStep === 'court_schedule';
  const showNoAction = summary.nextStep === 'team_review' && phase && phase !== 'draft';
  const title = summary.title?.trim() || summary.reference?.trim() || labels.referenceFallback;
  return (
    <>
      <h2 className={headlineClass(title)}>{title}</h2>
      <CasePhase phase={phase} turn={turn} size="large" showNoAction={Boolean(showNoAction)} />
      {summary.status === 'submitted_to_airline' && <p>{labels.statusValue}</p>}
      {!isRepeated && !showNoAction && (
        <p className={`type-lead ${styles.lead}`}>{labels.nextStepValue}</p>
      )}
      {href && (
        <Button asChild size="xl" className={styles.main}>
          <Link href={href}>
            {copy.home.open_case}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      )}
    </>
  );
}

function SeveralCases({ copy, count }: Readonly<{ copy: MemberPortalCopy; count: string | null }>) {
  const headline = `${copy.home.several}: ${count}`;
  return (
    <>
      <p className={styles.eyebrow}>{copy.home.greeting}</p>
      <h2 className={headlineClass(headline)}>{headline}</h2>
      <p className={`type-lead ${styles.lead}`}>{copy.home.several_hint}</p>
      <Button asChild size="xl" className={styles.main}>
        <Link href="/member/claims">
          {copy.home.open_cases}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </>
  );
}

async function NothingOpen({ canDraft, copy, locale, membershipPromise }: Props) {
  const membership = await membershipPromise.catch(() => null);
  const path = membership && newCasePath(membership.grantsNewCaseAccess, canDraft);
  // An unknown membership promises nothing here; its own place says that the read failed.
  const start = membership &&
    path && {
      lead: membership.grantsNewCaseAccess ? copy.home.calm_lead : copy.home.draft_hint,
      label:
        path === 'membership'
          ? copy.home.open_membership
          : copy.actions[actionBucket(membership)].label,
    };
  return (
    <>
      <p className={styles.eyebrow}>{copy.home.greeting}</p>
      <h2 className={headlineClass(copy.home.none)}>{copy.home.none}</h2>
      {start && (
        <>
          <p className={`type-lead ${styles.lead}`}>{start.lead}</p>
          <div data-testid="member-start">
            <Button asChild size="xl" className={styles.main}>
              <a href={`/${locale}/member/${path}`}>
                {start.label}
                <ArrowRight aria-hidden="true" />
              </a>
            </Button>
          </div>
        </>
      )}
    </>
  );
}
