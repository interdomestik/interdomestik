import type * as Member from '@interdomestik/domain-member';
import { ArrowRight } from 'lucide-react';
import { getLocale } from 'next-intl/server';

import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';

import { memberCaseHref } from './member-case-entry-link';
import { headlineClass } from './member-headline';
import type { MemberPortalCopy } from './member-portal-runtime';
import rows from './member-rows.module.css';
import styles from './member-task.module.css';
import type { MemberTurnResult } from './member-turn-region';

type Props = Readonly<{
  copy: MemberPortalCopy;
  promise: Promise<Member.CaseSummary[] | null>;
  turnPromise: Promise<MemberTurnResult>;
}>;

const CLOSED: ReadonlySet<Member.CaseLifecycleStatus> = new Set(['resolved', 'rejected']);

/**
 * What stands in large type when no document request is open: the case that waits for the member,
 * the only open case, or how many are open. It says nothing while a request, a failed read or an
 * empty list already takes the place.
 */
export async function MemberCaseFocus({ copy, promise, turnPromise }: Props) {
  const [summaries, turn] = await Promise.all([promise.catch(() => null), turnPromise]);
  if (!turn.ok || turn.request || !summaries?.length) return null;

  const open = summaries.filter(summary => !CLOSED.has(summary.status));
  if (open.length === 0) {
    return (
      <div data-focus="closed">
        <h2 className={headlineClass(copy.home.none)}>{copy.home.none}</h2>
        <p className={styles.lead}>{copy.regions.case.empty}</p>
      </div>
    );
  }

  const single =
    open.find(summary => summary.nextStep === 'member_action') ??
    (open.length === 1 ? open[0] : undefined);
  if (!single) {
    const headline = `${copy.home.several}: ${formatNumber(open.length, await getLocale())}`;
    return (
      <div data-focus="several">
        <h2 className={headlineClass(headline)}>{headline}</h2>
        <p className={styles.lead}>{copy.home.several_hint}</p>
        <Link className={rows.button} href="/member/claims">
          {copy.home.open_cases}
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    );
  }

  const labels = copy.caseLabels(single);
  const href = memberCaseHref(single.id);
  return (
    <div data-focus="case">
      <p className={styles.eyebrow}>{labels.statusValue}</p>
      <h2 className={headlineClass(labels.nextStepValue)}>{labels.nextStepValue}</h2>
      <p className={styles.lead}>
        {single.title?.trim() || single.reference?.trim() || labels.referenceFallback}
      </p>
      {href && (
        <Link className={rows.button} href={href}>
          {copy.home.open_case}
          <ArrowRight aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
