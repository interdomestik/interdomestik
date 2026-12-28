import { CASE_PHASES, casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { Suspense } from 'react';
import type * as Member from '@interdomestik/domain-member';
import { Button } from '@interdomestik/ui';
import { ArrowRight, FileText } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';

import { memberCaseHref } from './member-case-href';
import { OpenCasesArt } from './member-home-art';
import {
  caseTitle,
  focusedCase,
  isOpenCase,
  officeDeadlinePassed,
  previewWords,
} from './member-home-case';
import hero from './member-home-hero.module.css';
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

/**
 * The one thing that leads the page: an open document request, else the case that waits for the
 * member, the only open case or how many are open, else that nothing is open and how to start.
 */
export async function MemberCaseFocus(props: Props) {
  const { copy, locale, promise, turnCopy, turnPromise } = props;
  const turn = await turnPromise;
  if (turn.ok && turn.request) {
    const { request } = turn;
    const overdue = officeDeadlinePassed(request.dueAt);
    const fallback = <h2>{copy.home.open_case}</h2>;
    return (
      <MemberTurn
        copy={turnCopy}
        locale={locale}
        request={request}
        overdue={overdue}
        home={copy.home}
        caseHeading={
          <Suspense fallback={fallback}>
            <RequestCaseHeading
              claimId={request.claimId}
              promise={promise}
              copy={copy}
              titleWords={overdue ? 4 : 5}
            />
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
  const single = focusedCase(open);
  return (
    <div>
      <span hidden data-testid="member-turn-empty" />
      {single && <SingleCase copy={copy} summary={single} turnTitle={turnCopy.title} />}
      {!single && open.length > 0 && (
        <SeveralCases copy={copy} count={formatNumber(open.length, locale)} />
      )}
      {open.length === 0 && <NothingOpen {...props} />}
    </div>
  );
}

async function RequestCaseHeading({
  claimId,
  promise,
  copy,
  titleWords,
}: Readonly<{
  claimId: string;
  promise: Props['promise'];
  copy: MemberPortalCopy;
  titleWords: number;
}>) {
  const summaries = await promise.catch(() => null);
  const summary = summaries?.find(item => item.id === claimId);
  if (!summary) return <h2>{copy.home.open_case}</h2>;
  return (
    <>
      <h2>
        {previewWords(caseTitle(summary, copy.caseLabels(summary).referenceFallback), titleWords)}
      </h2>
      <HomePhase phase={casePhaseFromStatus(summary.status)} checkLabel={copy.home.check_phase} />
    </>
  );
}

function HomePhase({
  phase,
  checkLabel,
}: Readonly<{ phase: ReturnType<typeof casePhaseFromStatus>; checkLabel: string }>) {
  const t = useTranslations('claims');
  if (phase === null) return null;
  const current = CASE_PHASES[phase];
  const label =
    current.step === null
      ? t('status.draft')
      : (phase === 'check' && checkLabel) || t(`memberCase.phase.${current.label}`);
  return (
    <p className={hero.phase} data-testid="member-home-phase">
      {label}
    </p>
  );
}

function SingleCase({
  copy,
  summary,
  turnTitle,
}: Readonly<{ copy: MemberPortalCopy; summary: Member.CaseSummary; turnTitle: string }>) {
  const labels = copy.caseLabels(summary);
  const href = memberCaseHref(summary.id);
  const phase = casePhaseFromStatus(summary.status);
  const isTurn = summary.nextStep === 'member_action';
  const isRepeated = phase === 'court' && summary.nextStep === 'court_schedule';
  const title = caseTitle(summary, labels.referenceFallback);
  const next =
    summary.nextStep === 'team_review' && phase && phase !== 'draft'
      ? copy.home.quiet
      : labels.nextStepValue;
  return (
    <div className={styles.panel}>
      <div className={hero.hero} data-illustrated>
        <div className={hero.heroText}>
          {isTurn && (
            <p className={hero.eyebrow}>
              <FileText aria-hidden="true" />
              {turnTitle}
            </p>
          )}
          <h2>{previewWords(title, 5)}</h2>
          <HomePhase phase={phase} checkLabel={copy.home.check_phase} />
        </div>
        <OpenCasesArt />
      </div>
      <div className={styles.body}>
        {summary.status === 'submitted_to_airline' && <p>{labels.statusValue}</p>}
        {!isRepeated && <p className={styles.lead}>{next}</p>}
        {href && (
          <Button asChild size="xl" className={styles.main}>
            <Link href={href}>
              {copy.home.open_case}
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

function SeveralCases({ copy, count }: Readonly<{ copy: MemberPortalCopy; count: string | null }>) {
  return (
    <div className={styles.panel}>
      <div className={hero.hero} data-illustrated>
        <h2>
          {copy.home.several}: {count}
        </h2>
        <OpenCasesArt />
      </div>
      <div className={styles.body}>
        <p className={styles.lead}>{copy.home.several_hint}</p>
        <Button asChild size="xl" className={styles.main}>
          <Link href="/member/claims">
            {copy.home.open_cases}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </div>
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
    <div className={styles.panel}>
      <div className={hero.hero}>
        <h2>{copy.home.none}</h2>
      </div>
      {start && (
        <div className={styles.body}>
          <p className={styles.lead}>{start.lead}</p>
          <div data-testid="member-start">
            <Button asChild size="xl" className={styles.main}>
              <a href={`/${locale}/member/${path}`}>
                {start.label}
                <ArrowRight aria-hidden="true" />
              </a>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
