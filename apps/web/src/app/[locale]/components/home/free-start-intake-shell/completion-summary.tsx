import { Link } from '@/i18n/routing';
import { ArrowRight, CheckCircle2, PhoneCall } from 'lucide-react';

import { PRIMARY_ACTION_CLASS, SECONDARY_ACTION_CLASS } from './organizer-styles';
import type { ConfidenceLevel, FreeStartCopy, SupportContacts } from './types';

type Props = Readonly<{
  confidenceLevel: ConfidenceLevel;
  contacts: SupportContacts;
  continueHref: string;
  continueLabel: string;
  t: FreeStartCopy;
}>;

function confidenceClass(level: ConfidenceLevel) {
  const base = 'inline-flex rounded-full border px-3 py-1 text-sm font-[640]';
  if (level === 'high')
    return `${base} border-[hsl(var(--border-strong))] bg-primary-soft text-primary`;
  if (level === 'medium')
    return `${base} border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] text-warning-soft-foreground`;
  return `${base} border-[hsl(var(--destructive))] bg-[hsl(var(--destructive-soft))] text-[hsl(var(--destructive-soft-foreground))]`;
}

export function CompletionIntro({ t }: { t: FreeStartCopy }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 type-small font-[640]">
        <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
        {t('completion.badge')}
      </div>
      <h3 className="!text-[1.375rem]">{t('completion.heading')}</h3>
      <p className="type-small">{t('completion.body')}</p>
    </div>
  );
}

export function CompletionSummary(props: Props) {
  const hotlineFirst = props.confidenceLevel === 'low';
  return (
    <div data-testid="free-start-complete-pending-pack" className="space-y-5">
      <CompletionIntro t={props.t} />
      <div className="rounded-panel bg-primary-soft p-5">
        <p className="type-small">{props.t('completion.confidence.eyebrow')}</p>
        <span
          data-testid="free-start-confidence-level"
          className={confidenceClass(props.confidenceLevel)}
        >
          {props.t(`completion.confidence.levels.${props.confidenceLevel}.label`)}
        </span>
        <p className="mt-2 type-small">
          {props.t(`completion.confidence.levels.${props.confidenceLevel}.body`)}
        </p>
      </div>
      <div data-testid="free-start-next-step" className="border-t border-border pt-4">
        <p className="type-small font-[640]">{props.t('completion.nextStep.heading')}</p>
        <p className="mt-2 type-small">
          {props.t(`completion.nextStep.levels.${props.confidenceLevel}`)}
        </p>
      </div>
      <div className="flex flex-col gap-3">
        {hotlineFirst ? (
          <a href={props.contacts.telHref} className={PRIMARY_ACTION_CLASS}>
            <PhoneCall aria-hidden="true" className="h-4 w-4" />
            {props.t('completion.cta.hotline.low')}
          </a>
        ) : (
          <Link href={props.continueHref} className={PRIMARY_ACTION_CLASS}>
            {props.continueLabel}
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        )}
        {hotlineFirst ? (
          <Link href={props.continueHref} className={SECONDARY_ACTION_CLASS}>
            {props.continueLabel}
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        ) : (
          <a href={props.contacts.telHref} className={SECONDARY_ACTION_CLASS}>
            <PhoneCall aria-hidden="true" className="h-4 w-4" />
            {props.t('completion.cta.hotline.secondary')}
          </a>
        )}
      </div>
    </div>
  );
}
