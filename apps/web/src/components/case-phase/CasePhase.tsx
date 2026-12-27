import 'server-only';

import {
  Check,
  ChevronDown,
  Flag,
  Gavel,
  MessagesSquare,
  Scale,
  Search,
  Send,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { formatNumber } from '@/lib/utils/number';

import { CASE_PHASES, type CasePhaseName, type CasePhaseTurn } from './case-phase';
import styles from './case-phase.module.css';
import officeStyles from './case-phase-office-detail.module.css';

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
  size: 'large' | 'small' | 'officeList' | 'label';
  showNoAction?: boolean;
  checkLabel?: string;
  hideTurn?: boolean;
  turnLabel?: string;
  details?: ReactNode;
  occurred?: ReadonlySet<CasePhaseName>;
  officePosition?: (step: number, total: number) => string;
}>;

export function CasePhase({
  phase,
  turn,
  size,
  showNoAction,
  checkLabel,
  hideTurn,
  occurred,
  turnLabel,
  details,
  officePosition,
}: Props) {
  const t = useTranslations('claims');
  const locale = useLocale();
  if (phase === null) return null;
  const current = CASE_PHASES[phase];
  const isOfficeList = size === 'officeList';
  if (current.step === null) {
    return (
      <span className={isOfficeList ? styles.officePhase : 'text-sm'}>{t('status.draft')}</span>
    );
  }

  const outcome = 'outcome' in current ? current.outcome : null;
  const tone = outcome ?? turn;
  const markLabel = (phase === 'check' && checkLabel) || t(`memberCase.phase.${current.label}`);
  if (size === 'label') {
    const Icon = phaseIcon(MARKS[current.step - 1].Icon, 'current', phase);
    return (
      <span className={styles.phaseLabel}>
        <Icon aria-hidden="true" />
        <span>{markLabel}</span>
      </span>
    );
  }
  const OutcomeIcon = outcome === 'resolved' ? Check : X;
  const caption = outcome || !turnLabel ? tone && t(`memberCase.phase.${tone}`) : turnLabel;
  if (size !== 'large') {
    const OfficeIcon = isOfficeList
      ? phaseIcon(MARKS[current.step - 1].Icon, 'current', phase)
      : null;
    return (
      <span
        className={styles.small}
        data-office-list-phase={isOfficeList ? '' : undefined}
        data-tone={tone}
        data-testid="case-phase-small"
      >
        <span className={styles.bar} aria-hidden="true">
          {MARKS.map(({ label }, index) => (
            <span key={label} data-mark={markState(index + 1, current.step)} />
          ))}
        </span>
        <span className={styles.legend}>
          <strong aria-hidden="true" className={isOfficeList ? styles.officePhase : undefined}>
            {OfficeIcon && <OfficeIcon className={styles.officeIcon} aria-hidden="true" />}
            {markLabel}
          </strong>
          <span className="sr-only">
            {t('memberCase.phase.position', {
              phase: markLabel,
              step: formatNumber(current.step, locale) ?? '',
              total: formatNumber(MARKS.length, locale) ?? '',
            })}
          </span>
          {caption && (!hideTurn || outcome) && (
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
    <div
      className={officePosition ? `${styles.large} ${officeStyles.detail}` : styles.large}
      data-tone={tone}
      data-testid="case-phase-large"
    >
      <CasePhaseTrack phase={phase} step={current.step} markLabel={markLabel} occurred={occurred} />
      {officePosition && (
        <details className={officeStyles.details}>
          <summary>
            <span>{officePosition(current.step, MARKS.length)}</span>
            <strong>{markLabel}</strong>
            <ChevronDown aria-hidden="true" />
          </summary>
          <ol>
            {MARKS.map(({ label }, index) => (
              <li key={label}>
                {index + 1 === current.step ? markLabel : t(`memberCase.phase.${label}`)}
              </li>
            ))}
          </ol>
        </details>
      )}
      {!officePosition && caption && (
        <p className={styles.caption} data-testid="member-claim-turn">
          {caption}
        </p>
      )}
      {details}
      {tone === 'office' && showNoAction && (
        <p className={styles.note}>{t('memberCase.phase.noAction')}</p>
      )}
    </div>
  );
}

function CasePhaseTrack({
  phase,
  step,
  markLabel,
  occurred,
}: Pick<Props, 'occurred'> & Readonly<{ phase: CasePhaseName; step: number; markLabel: string }>) {
  const t = useTranslations('claims.memberCase.phase');
  return (
    <ol className={styles.track} aria-label={t('label')}>
      {MARKS.map(({ label, Icon }, index) => {
        const position = markState(index + 1, step);
        const past = position === 'done';
        const name = past && label === 'talks' && occurred?.has('court') ? 'court' : label;
        const completed = past && name !== 'end' && occurred?.has(name);
        const state = past && occurred?.size && !completed ? 'later' : position;
        const isCurrent = position === 'current';
        const MarkIcon = completed
          ? Check
          : phaseIcon(name === 'court' ? Gavel : Icon, position, phase);
        return (
          <li key={label} data-mark={state} aria-current={isCurrent ? 'step' : undefined}>
            <span className={styles.mark}>
              <MarkIcon aria-hidden="true" />
            </span>
            <span
              className={styles.word}
              data-testid={isCurrent ? 'case-phase-current' : undefined}
            >
              {isCurrent ? markLabel : t(name)}
              {completed && <span className="sr-only">, {t('done')}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function markState(step: number, current: number) {
  if (step < current) return 'done';
  return step === current ? 'current' : 'later';
}

function phaseIcon(Icon: typeof Send, state: ReturnType<typeof markState>, phase: CasePhaseName) {
  if (state !== 'current') return Icon;
  if (phase === 'court') return Gavel;
  if (phase === 'resolved') return Check;
  return phase === 'rejected' ? X : Icon;
}
