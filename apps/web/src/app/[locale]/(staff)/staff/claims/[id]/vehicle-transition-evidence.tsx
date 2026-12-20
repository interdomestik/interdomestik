'use client';

import {
  invalidateVehicleTransitionEvidence,
  recordVehicleTransitionEvidence,
} from '@/actions/staff-claims/transition-evidence';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type ReactNode } from 'react';
import styles from './vehicle-transition-evidence.module.css';
import { VehicleEvidenceRecordForm } from './vehicle-evidence-record-form';

type VehicleEvidenceKind = 'vehicle_valuation_delta' | 'service_consent';
export type VehicleEvidenceItem = {
  id: string;
  kind: VehicleEvidenceKind;
  documentId: string | null;
  stale: boolean;
};
// `version` is the database digest of the document facts shown for review; null = not eligible.
type VehicleEvidenceDocument = { id: string; name: string; version: string | null };
type VehicleEvidenceInput =
  | {
      action: 'record';
      claimId: string;
      kind: VehicleEvidenceKind;
      documentId: string;
      documentVersion: string;
      attested: true;
    }
  | { action: 'invalidate'; claimId: string; evidenceId: string };

export function VehicleTransitionEvidence({
  claimId,
  documents,
  evidence,
  retryHref,
  retryLabel,
}: Readonly<{
  claimId: string;
  documents: readonly VehicleEvidenceDocument[] | null;
  evidence: readonly VehicleEvidenceItem[] | null;
  // Same-case full-page URL (both register pages kept); shown only after a failed read.
  retryHref?: string;
  retryLabel?: string;
}>) {
  const t = useTranslations('agent-claims.claims.vehicleEvidence');
  const router = useRouter();
  const id = useId();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<'saved' | 'invalidated' | 'failed' | null>(null);
  // Bumped after every save so every record form remounts with no selection and no tick.
  const [epoch, setEpoch] = useState(0);

  async function save(input: VehicleEvidenceInput) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const result =
        input.action === 'record'
          ? await recordVehicleTransitionEvidence(input)
          : await invalidateVehicleTransitionEvidence(input);
      const done = input.action === 'record' ? 'saved' : 'invalidated';
      setFeedback(result.success ? done : 'failed');
      if (result.success) {
        setEpoch(value => value + 1);
        router.refresh();
      }
    } catch {
      setFeedback('failed');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const kinds = ['vehicle_valuation_delta', 'service_consent'] as const;
  return (
    <section
      aria-labelledby={`${id}-title`}
      className={`${styles.panel} space-y-4`}
      data-testid="vehicle-transition-evidence"
    >
      <h3 id={`${id}-title`} className="font-semibold">
        {t('title')}
      </h3>
      <p className="text-sm text-muted-foreground">{t('requirements')}</p>
      {documents === null || evidence === null ? (
        <div className="space-y-2">
          <p role="alert">{t('read_failed')}</p>
          {retryHref && retryLabel ? (
            // A full-page load re-runs the assigned reads; 44px target with a visible focus ring.
            <a
              className="inline-flex min-h-11 min-w-11 items-center rounded-md underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
              href={retryHref}
            >
              {retryLabel}
            </a>
          ) : null}
        </div>
      ) : (
        kinds.map(kind => {
          const candidates = documents.flatMap(document =>
            document.version === null
              ? []
              : [{ id: document.id, name: document.name, version: document.version }]
          );
          const current = evidence.find(item => item.kind === kind);
          let body: ReactNode;
          if (current) {
            body = (
              <div className="space-y-2">
                <p className="text-sm">{t(current.stale ? 'stale' : 'recorded')}</p>
                <p className="break-words text-sm text-muted-foreground">
                  {documents.find(document => document.id === current.documentId)?.name ??
                    t('source_document')}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void save({ action: 'invalidate', claimId, evidenceId: current.id })
                  }
                >
                  {t('invalidate')}
                </Button>
              </div>
            );
          } else if (candidates.length === 0) {
            body = <p className="text-sm text-muted-foreground">{t('no_documents')}</p>;
          } else {
            body = (
              <VehicleEvidenceRecordForm
                key={`${kind}:${epoch}`}
                kind={kind}
                idPrefix={id}
                busy={busy}
                candidates={candidates}
                onRecord={({ documentId, documentVersion }) => {
                  if (!documentId || !documentVersion) {
                    setFeedback('failed');
                    return;
                  }
                  void save({
                    action: 'record',
                    claimId,
                    kind,
                    documentId,
                    documentVersion,
                    attested: true,
                  });
                }}
              />
            );
          }
          return (
            <div key={kind} className="space-y-3 border-t pt-3">
              <h4 className="font-medium">{t(kind)}</h4>
              {body}
            </div>
          );
        })
      )}
      <output aria-live="polite" aria-atomic="true" className="block text-sm">
        {feedback && feedback !== 'failed' ? t(feedback) : null}
      </output>
      {feedback === 'failed' ? <p role="alert">{t('failed')}</p> : null}
    </section>
  );
}
