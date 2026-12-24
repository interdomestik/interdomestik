import type { ClaimPack } from '@interdomestik/domain-claims/claim-pack';
import { AlertTriangle, CheckCircle2, Circle } from 'lucide-react';

import { getEvidenceCopy, type ResultCopy } from './result-copy';

type Item = ClaimPack['evidenceChecklist']['items'][number];

function EvidenceIcon({ item }: Readonly<{ item: Item }>) {
  if (item.likelyAvailable) {
    return <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-success" />;
  }
  if (item.required) {
    return (
      <AlertTriangle
        aria-hidden="true"
        className="mt-0.5 h-5 w-5 shrink-0 text-warning-soft-foreground"
      />
    );
  }
  return <Circle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />;
}

function getStatusKey(item: Item): string {
  if (item.likelyAvailable) return 'available';
  return item.required ? 'required' : 'optional';
}

export function EvidenceSection({
  checklist,
  t,
}: Readonly<{ checklist: ClaimPack['evidenceChecklist']; t: ResultCopy }>) {
  return (
    <section
      data-testid="claim-pack-evidence"
      aria-labelledby="claim-pack-evidence-heading"
      className="space-y-5 py-8"
    >
      <div className="space-y-2">
        <h4
          id="claim-pack-evidence-heading"
          className="text-[1.375rem] font-[670] leading-tight tracking-[-0.025em]"
        >
          {t('evidence.heading')}
        </h4>
        <p className="text-muted-foreground">
          {t('evidence.summary', {
            available: checklist.likelyAvailableCount,
            required: checklist.requiredCount,
          })}
        </p>
      </div>
      <ul className="grid min-w-0 gap-x-8 gap-y-5 lg:grid-cols-2">
        {checklist.items.map(item => {
          const copy = getEvidenceCopy(t, item.id);
          return (
            <li
              key={item.id}
              className="flex min-w-0 items-start gap-3 border-t border-border pt-4"
            >
              <EvidenceIcon item={item} />
              <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                <p className="font-[640]">{copy.name}</p>
                <p className="text-muted-foreground">{copy.description}</p>
                <p className="type-small">{t(`evidence.status.${getStatusKey(item)}`)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
