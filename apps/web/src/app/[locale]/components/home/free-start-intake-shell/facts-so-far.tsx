import type { DraftState, FreeStartCopy } from './types';

type Props = Readonly<{
  draft: DraftState;
  issueLabel: string;
  outcomeLabel: string;
  t: FreeStartCopy;
}>;

/** What the visitor has answered, beside the question on a wide screen. */
export function FactsSoFar({ draft, issueLabel, outcomeLabel, t }: Props) {
  const facts = [
    ['summaryLabel', draft.summary],
    ['issueLabel', draft.issueType && issueLabel],
    ['dateLabel', draft.incidentDate],
    ['counterpartyLabel', draft.counterparty],
    ['outcomeLabel', draft.desiredOutcome && outcomeLabel],
  ] as const;
  return (
    <aside
      data-testid="free-start-so-far"
      aria-labelledby="free-start-so-far-heading"
      className="hidden self-start rounded-panel border border-border bg-card p-6 min-[900px]:block"
    >
      <h3 id="free-start-so-far-heading" className="!text-[1.375rem]">
        {t('soFar.heading')}
      </h3>
      <dl className="mt-4 space-y-3">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="type-small">{t(`preview.${label}`)}</dt>
            <dd className="line-clamp-3 font-[640]">{value || '–'}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
