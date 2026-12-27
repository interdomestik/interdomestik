import { HomeDisclosure } from '@/app/[locale]/components/home/home-disclosure';
import type { CommercialBillingTermsProps } from '@/components/commercial/billing-terms';
import type {
  CoverageCellTone,
  CoverageMatrixProps,
} from '@/components/commercial/coverage-matrix';
import { ArrowRight, Check, Clock, CornerUpRight, Minus } from 'lucide-react';

const coverageSigns = {
  included: { Icon: Check, color: 'text-success' },
  escalation: { Icon: ArrowRight, color: 'text-primary' },
  referral: { Icon: CornerUpRight, color: 'text-warning-soft-foreground' },
  laterPhase: { Icon: Clock, color: 'text-muted-foreground' },
  unavailable: { Icon: Minus, color: 'text-muted-foreground' },
} satisfies Record<CoverageCellTone, unknown>;

export function PricingCoverageRows({
  columns,
  eyebrow,
  footerBody,
  footerTitle,
  rowHeaderTitle,
  rows,
  sectionTestId,
  subtitle,
  title,
}: CoverageMatrixProps) {
  return (
    <section className="space-y-2" data-testid={sectionTestId}>
      {eyebrow && <p className="text-sm font-semibold text-muted-foreground">{eyebrow}</p>}
      <h2>{title}</h2>
      <p className="text-sm text-muted-foreground">{subtitle}</p>
      <p className="pt-2 text-sm font-semibold">{rowHeaderTitle}</p>
      <div
        className="divide-y divide-border border-y border-border"
        data-testid="pricing-coverage-rows"
      >
        {rows.map(row => (
          <HomeDisclosure key={row.title} label={row.title} plain>
            <p className="text-sm text-muted-foreground">{row.description}</p>
            <dl className="mt-2 space-y-2 text-sm">
              {row.cells.map(({ label, tone }, index) => {
                const column = columns[index];
                const { Icon, color } = coverageSigns[tone];
                return (
                  <div key={column}>
                    <dt className="font-semibold">{column}</dt>
                    <dd className="flex items-start gap-2">
                      <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${color}`} />
                      <span className="min-w-0">{label}</span>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </HomeDisclosure>
        ))}
      </div>
      <HomeDisclosure label={footerTitle} plain>
        <p className="text-sm">{footerBody}</p>
      </HomeDisclosure>
    </section>
  );
}

export function PricingTermRows({
  allPlans,
  eyebrow,
  footerBody,
  footerTitle,
  sectionTestId,
  sections,
  subtitle,
  title,
}: CommercialBillingTermsProps & Readonly<{ allPlans: string }>) {
  return (
    <section className="space-y-2" data-testid={sectionTestId}>
      <p className="text-sm font-semibold">{allPlans}</p>
      {eyebrow && <p className="text-sm text-muted-foreground">{eyebrow}</p>}
      <h2>{title}</h2>
      <p className="text-sm text-muted-foreground">{subtitle}</p>
      <div className="divide-y divide-border border-t border-border">
        {[...sections, { body: footerBody, title: footerTitle }].map(rule => (
          <HomeDisclosure key={rule.title} label={rule.title} plain>
            <p className="text-sm">{rule.body}</p>
          </HomeDisclosure>
        ))}
      </div>
    </section>
  );
}
