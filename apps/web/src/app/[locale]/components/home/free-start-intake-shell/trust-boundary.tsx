import { ShieldCheck } from 'lucide-react';

import type { FreeStartCopy } from './types';

/** Keep full disclosure outside the supported neutral presentation. */
export function TrustBoundary({
  t,
  concise = false,
}: Readonly<{ t: FreeStartCopy; concise?: boolean }>) {
  return (
    <div
      data-testid="free-start-trust-boundary"
      className="flex items-start gap-3 border-t border-border pt-5 text-muted-foreground"
    >
      <ShieldCheck aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
      <div className="space-y-1">
        <p className="type-small font-[640] text-foreground">{t('trustBoundary.heading')}</p>
        <p className="type-small">{t(concise ? 'trustBoundary.short' : 'trustBoundary.body')}</p>
      </div>
    </div>
  );
}
