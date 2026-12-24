import { Check, ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

import { EVIDENCE_ITEM_IDS } from './constants';
import type { CategoryId, FreeStartCopy } from './types';

type NoteProps = Readonly<{ badge: string; children: ReactNode; heading: string; testId: string }>;

/** Closed by default: the question stays alone in view, and the reading is there for who wants it. */
function Note({ badge, children, heading, testId }: NoteProps) {
  return (
    <details data-testid={testId} className="group border-b border-border">
      <summary className="flex min-h-[3.125rem] cursor-pointer list-none items-center gap-3 rounded-lg py-2 font-[640] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{badge}</span>
        <ChevronDown
          aria-hidden="true"
          className="h-5 w-5 shrink-0 text-primary transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="space-y-1.5 pb-4 text-muted-foreground">
        <p className="font-[640] text-foreground">{heading}</p>
        {children}
      </div>
    </details>
  );
}

export function TrustGuidance({
  selectedCategory,
  t,
}: Readonly<{ selectedCategory: CategoryId | null; t: FreeStartCopy }>) {
  const evidence = `trust.evidence.${selectedCategory ?? 'placeholder'}`;

  return (
    <div className="border-t border-border">
      <Note
        testId="free-start-evidence-guidance"
        badge={t('trust.evidence.badge')}
        heading={t(`${evidence}.heading`)}
      >
        <p>{t(`${evidence}.body`)}</p>
        {selectedCategory ? (
          <ul className="space-y-1.5">
            {EVIDENCE_ITEM_IDS.map(item => (
              <li key={item} className="flex items-start gap-2">
                <Check aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-success" />
                <span className="min-w-0">{t(`${evidence}.items.${item}`)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Note>
      <Note
        testId="free-start-privacy-note"
        badge={t('trust.privacy.badge')}
        heading={t('trust.privacy.heading')}
      >
        <p>{t('trust.privacy.body')}</p>
      </Note>
      <Note
        testId="free-start-triage-note"
        badge={t('trust.triage.badge')}
        heading={t('trust.triage.heading')}
      >
        <p>{t('trust.triage.body')}</p>
      </Note>
    </div>
  );
}
