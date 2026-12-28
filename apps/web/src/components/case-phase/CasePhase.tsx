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
import disclosureStyles from './case-phase-disclosure.module.css';
import styles from './case-phase.module.css';
import officeStyles from './case-phase-office-detail.module.css';
import memberStyles from './member-case-phase.module.css';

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
  size: 'large' | 'memberDetail' | 'small' | 'officeList' | 'label';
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
  function renderSmallPhase(step: number) {
    const OfficeIcon = isOfficeList ? phaseIcon(MARKS[step - 1].Icon, 'current', phaseValue) : null;
    return (
      <span
        className={`${styles.small} ${isOfficeList ? '' : memberStyles.memberList}`}
        data-office-list-phase={isOfficeList ? '' : undefined}
        data-tone={tone}
        data-testid="case-phase-small"
      >
        <span className={styles.bar} aria-hidden="true">
          {MARKS.map(({ label }, index) => (
            <span key={label} data-mark={markState(index + 1, step)} />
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
              step: formatNumber(step, locale) ?? '',
              total: formatNumber(MARKS.length, locale) ?? '',
            })}
          </span>
          {caption && (!hideTurn || outcome) && (
            <span className={styles.pill} data-phase-pill="">
              {outcome && <OutcomeIcon aria-hidden="true" />}
              {caption}
            </span>
          )}
        </span>
      </span>
    );
  }

  const phaseValue = phase;
  if (size === 'small' || size === 'officeList') return renderSmallPhase(current.step);

  const memberDetail = size === 'memberDetail';
  const phaseWords = (memberDetail || officePosition) && (
    <ol className={memberDetail ? memberStyles.phaseWords : undefined}>
      {MARKS.map(({ label }, index) => (
        <li
          key={label}
          aria-current={memberDetail && index + 1 === current.step ? 'step' : undefined}
        >
          {index + 1 === current.step ? markLabel : t(`memberCase.phase.${label}`)}
        </li>
      ))}
    </ol>
  );

  if (memberDetail) {
    return (
      <details
        className={`${styles.large} ${memberStyles.memberDetail}`}
        data-tone={tone}
        data-testid="case-phase-large"
      >
        <summary>
          <CasePhaseTrack
            phase={phase}
            step={current.step}
            markLabel={markLabel}
            occurred={occurred}
            compact
          />
          <CasePhaseDisclosureLabel
            position={t('memberCase.phase.step', {
              step: formatNumber(current.step, locale) ?? '',
              total: formatNumber(MARKS.length, locale) ?? '',
            })}
            markLabel={markLabel}
            memberDetail
          />
        </summary>
        {phaseWords}
      </details>
    );
  }

  return renderLargePhase(current.step);

  function renderLargePhase(step: number) {
    return (
      <div
        className={officePosition ? `${styles.large} ${officeStyles.detail}` : styles.large}
        data-tone={tone}
        data-testid="case-phase-large"
      >
        <CasePhaseTrack phase={phaseValue} step={step} markLabel={markLabel} occurred={occurred} />
        {officePosition && (
          <details className={officeStyles.details}>
            <summary>
              <CasePhaseDisclosureLabel
                position={officePosition(step, MARKS.length)}
                markLabel={markLabel}
              />
            </summary>
            {phaseWords}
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
}

function CasePhaseDisclosureLabel({
  position,
  markLabel,
  memberDetail,
}: Readonly<{ position: string; markLabel: string; memberDetail?: boolean }>) {
  return (
    <span className={disclosureStyles.label}>
      <span className={disclosureStyles.words}>
        <span>{position}</span>
        <strong data-testid={memberDetail ? 'case-phase-current' : undefined}>{markLabel}</strong>
      </span>
      <ChevronDown aria-hidden="true" />
    </span>
  );
}

function CasePhaseTrack({
  phase,
  step,
  markLabel,
  occurred,
  compact = false,
}: Pick<Props, 'occurred'> &
  Readonly<{ phase: CasePhaseName; step: number; markLabel: string; compact?: boolean }>) {
  const t = useTranslations('claims.memberCase.phase');
  const Track = compact ? 'span' : 'ol';
  const Mark = compact ? 'span' : 'li';
  return (
    <Track
      className={styles.track}
      data-phase-track=""
      aria-label={t('label')}
      aria-hidden={compact || undefined}
    >
      {MARKS.map(({ label, Icon }, index) => {
        const position = markState(index + 1, step);
        const past = position === 'done';
        const name = past && label === 'talks' && occurred?.has('court') ? 'court' : label;
        const completed = past && name !== 'end' && occurred?.has(name);
        const state = past && occurred?.size && !completed ? 'later' : position;
        const isCurrent = position === 'current';
        const markIcon = () => (name === 'court' ? Gavel : Icon);
        const MarkIcon =
          completed || (compact && state === 'done')
            ? Check
            : phaseIcon(markIcon(), position, phase);
        return (
          <Mark
            key={label}
            data-mark={state}
            data-phase-step=""
            aria-current={isCurrent ? 'step' : undefined}
          >
            <span className={styles.mark}>
              <MarkIcon aria-hidden="true" />
            </span>
            {!compact && (
              <span
                className={styles.word}
                data-testid={isCurrent ? 'case-phase-current' : undefined}
              >
                {isCurrent ? markLabel : t(name)}
                {completed && <span className="sr-only">, {t('done')}</span>}
              </span>
            )}
          </Mark>
        );
      })}
    </Track>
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
