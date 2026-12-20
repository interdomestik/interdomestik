import { useId } from 'react';

type OfficeCashOfferSummaryProps = Readonly<{
  labels: {
    title: string;
    amount: string;
    termsVersion: string;
    fiscalReference: string;
    series: string;
    number: string;
    missingFiscalReference: string;
  };
  amountText: string;
  termsVersion: string;
  fiscalReference: { series: string; number: string } | null;
}>;

export function OfficeCashOfferSummary({
  labels,
  amountText,
  termsVersion,
  fiscalReference,
}: OfficeCashOfferSummaryProps) {
  const titleId = useId();

  return (
    <section
      aria-labelledby={titleId}
      className="min-w-0 space-y-3 rounded-xl border bg-card p-4 text-card-foreground [overflow-wrap:anywhere]"
    >
      <h2 id={titleId} className="text-base font-semibold">
        {labels.title}
      </h2>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt>{labels.amount}</dt>
          <dd className="font-medium">
            <bdi>{amountText}</bdi>
          </dd>
        </div>
        <div>
          <dt>{labels.termsVersion}</dt>
          <dd className="font-medium">
            <bdi>{termsVersion}</bdi>
          </dd>
        </div>
      </dl>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{labels.fiscalReference}</h3>
        {fiscalReference ? (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt>{labels.series}</dt>
              <dd className="font-medium">
                <bdi>{fiscalReference.series}</bdi>
              </dd>
            </div>
            <div>
              <dt>{labels.number}</dt>
              <dd className="font-medium">
                <bdi>{fiscalReference.number}</bdi>
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm">{labels.missingFiscalReference}</p>
        )}
      </div>
    </section>
  );
}
