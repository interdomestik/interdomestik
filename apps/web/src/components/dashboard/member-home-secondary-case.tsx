import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { Link } from '@/i18n/routing';
import type { CaseSummary } from '@interdomestik/domain-member';
import { CarFront, ChevronRight, Folder } from 'lucide-react';

import { memberCaseHref } from './member-case-href';
import {
  caseRank,
  caseTitle,
  focusedCase,
  HOME_CASE_LIMIT,
  isOpenCase,
  previewWords,
} from './member-home-case';
import styles from './member-home.module.css';
import type { MemberPortalCopy } from './member-portal-runtime';
import type { MemberTurnResult } from './member-turn-region';

type Props = Readonly<{
  copy: MemberPortalCopy;
  promise: Promise<CaseSummary[] | null>;
  turnPromise: Promise<MemberTurnResult>;
}>;

export async function MemberHomeSecondaryCase({ copy, promise, turnPromise }: Props) {
  const [summaries, turn] = await Promise.all([promise.catch(() => null), turnPromise]);
  if (!summaries?.length) return null;
  const request = turn.ok ? turn.request : null;
  const primary = turn.ok && !request ? focusedCase(summaries.filter(isOpenCase)) : undefined;
  const primaryId = request?.claimId ?? primary?.id;
  const waiting = new Set(request?.waitingClaimIds);
  const [summary] = summaries
    .filter(item => item.id !== primaryId)
    .sort((a, b) => caseRank(a, waiting) - caseRank(b, waiting));
  if (!summary) return null;

  const labels = copy.caseLabels(summary);
  const href = memberCaseHref(summary.id);
  const yourTurn = caseRank(summary, waiting) === 0;
  const line = waiting.has(summary.id)
    ? copy.home.your_turn
    : summary.status === 'evaluation' && !yourTurn && turn.ok
      ? copy.home.office_assessment
      : summary.status === 'submitted_to_airline' || !turn.ok
        ? labels.statusValue
        : labels.nextStepValue;
  const Sign = summary.caseKind === 'accident' ? CarFront : Folder;
  return (
    <>
      <article
        className={`${styles.panel} ${styles.secondary}`}
        data-testid="member-secondary-case"
      >
        <div className={styles.secondaryHead}>
          <span className={styles.sign}>
            <Sign aria-hidden="true" />
          </span>
          <div>
            <h2>{previewWords(caseTitle(summary, labels.referenceFallback), 5)}</h2>
            <p className={styles.lead}>{previewWords(line, 5)}</p>
            <CasePhase
              phase={casePhaseFromStatus(summary.status)}
              turn={yourTurn ? 'you' : turn.ok ? 'office' : null}
              size="small"
              hideTurn
              checkLabel={copy.home.check_phase}
            />
          </div>
        </div>
        {href && (
          <Link className={styles.progress} href={href}>
            {copy.home.view_progress}
            <ChevronRight aria-hidden="true" />
          </Link>
        )}
      </article>
      {summaries.length > HOME_CASE_LIMIT && (
        <Link href="/member/claims" className={styles.progress}>
          {copy.home.all_cases}
        </Link>
      )}
    </>
  );
}
