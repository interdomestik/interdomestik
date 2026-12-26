import 'server-only';

import { Check, Flag, Gavel, MessagesSquare, Scale, Search, Send, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { formatNumber } from '@/lib/utils/number';

import { CASE_PHASES, type CasePhaseName, type CasePhaseTurn } from './case-phase';
import styles from './case-phase.module.css';

const MARKS = [
  { label: 'sent', Icon: Send },
  { label: 'check', Icon: Search },
  { label: 'assessment', Icon: Scale },
  { label: 'talks', Icon: MessagesSquare },
  { label: 'end', Icon: Flag },
] as const;

type Props = Readonly<{
  phase: CasePhaseName | null;
  turn: CasePhaseTurn;
  size: 'large' | 'small';
  showNoAction?: boolean;
}>;

export function CasePhase({ phase, turn, size, showNoAction }: Props) {
  const t = useTranslations('claims');
  const locale = useLocale();
  if (phase === null) return null;
  const current = CASE_PHASES[phase];
  if (current.step === null) return <span className="text-sm">{t('status.draft')}</span>;

  const outcome = 'outcome' in current ? current.outcome : null;
  const tone = outcome ?? turn;
  const markLabel = t(`memberCase.phase.${current.label}`);
  const OutcomeIcon = outcome === 'resolved' ? Check : X;
  const caption = tone && t(`memberCase.phase.${tone}`);
  if (size === 'small') {
    return (
      <span className={styles.small} data-tone={tone} data-testid="case-phase-small">
        <span className={styles.bar} aria-hidden="true">
          {MARKS.map(({ label }, index) => (
            <span key={label} data-mark={markState(index + 1, current.step)} />
          ))}
        </span>
        <span className={styles.legend}>
          <strong aria-hidden="true">{markLabel}</strong>
          <span className="sr-only">
            {t('memberCase.phase.position', {
              phase: markLabel,
              step: formatNumber(current.step, locale) ?? '',
              total: formatNumber(MARKS.length, locale) ?? '',
            })}
          </span>
          {caption && (
            <span className={styles.pill}>
              {outcome && <OutcomeIcon aria-hidden="true" />}
              {caption}
            </span>
          )}
        </span>
      </span>
    );
  }

  return (
    <div className={styles.large} data-tone={tone} data-testid="case-phase-large">
      <ol className={styles.track} role="list" aria-label={t('memberCase.phase.label')}>
        {MARKS.map(({ label, Icon }, index) => {
          const state = markState(index + 1, current.step);
          const isCurrent = state === 'current';
          const MarkIcon = phaseIcon(Icon, state, phase);
          return (
            <li key={label} data-mark={state} aria-current={isCurrent ? 'step' : undefined}>
              <span className={styles.mark}>
                <MarkIcon aria-hidden="true" />
              </span>
              <span
                className={styles.word}
                data-testid={isCurrent ? 'case-phase-current' : undefined}
              >
                {isCurrent ? markLabel : t(`memberCase.phase.${label}`)}
                {state === 'done' && (
                  <span className="sr-only">, {t('memberCase.phase.done')}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {caption && (
        <p className={styles.caption} data-testid="member-claim-turn">
          {caption}
        </p>
      )}
      {tone === 'office' && showNoAction && (
        <p className={styles.note}>{t('memberCase.phase.noAction')}</p>
      )}
    </div>
  );
}

function markState(step: number, current: number) {
  if (step < current) return 'done';
  return step === current ? 'current' : 'later';
}

function phaseIcon(Icon: typeof Send, state: ReturnType<typeof markState>, phase: CasePhaseName) {
  if (state === 'done') return Check;
  if (state !== 'current') return Icon;
  if (phase === 'court') return Gavel;
  if (phase === 'resolved') return Check;
  return phase === 'rejected' ? X : Icon;
}
