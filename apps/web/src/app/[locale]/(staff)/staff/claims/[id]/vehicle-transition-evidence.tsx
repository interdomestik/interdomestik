'use client';

import {
  invalidateVehicleTransitionEvidence,
  recordVehicleTransitionEvidence,
} from '@/actions/staff-claims/transition-evidence';
import { Button, Label } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import styles from './vehicle-transition-evidence.module.css';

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
}: Readonly<{
  claimId: string;
  documents: readonly VehicleEvidenceDocument[] | null;
  evidence: readonly VehicleEvidenceItem[] | null;
}>) {
  const t = useTranslations('agent-claims.claims.vehicleEvidence');
  const router = useRouter();
  const id = useId();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<'saved' | 'invalidated' | 'failed' | null>(null);
  // What staff selected, and the (document, digest) that was on screen when they ticked the box.
  const [selected, setSelected] = useState<Partial<Record<VehicleEvidenceKind, string>>>({});
  const [ticked, setTicked] = useState<
    Partial<Record<VehicleEvidenceKind, { documentId: string; version: string }>>
  >({});

  function versionOf(documentId: string | undefined) {
    return documents?.find(document => document.id === documentId)?.version ?? null;
  }
  // The attestation holds only while the selected document and its digest are the ones ticked.
  function attestation(kind: VehicleEvidenceKind) {
    const claim = ticked[kind];
    const documentId = selected[kind];
    return claim && documentId === claim.documentId && versionOf(documentId) === claim.version
      ? claim
      : null;
  }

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
      setFeedback(
        result.success ? (input.action === 'record' ? 'saved' : 'invalidated') : 'failed'
      );
      if (result.success) router.refresh();
    } catch {
      setFeedback('failed');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function record(event: FormEvent<HTMLFormElement>, kind: VehicleEvidenceKind) {
    event.preventDefault();
    const bound = attestation(kind);
    if (!bound) {
      setFeedback('failed');
      return;
    }
    void save({
      action: 'record',
      claimId,
      kind,
      documentId: bound.documentId,
      documentVersion: bound.version,
      attested: true,
    });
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
        <p role="alert">{t('read_failed')}</p>
      ) : (
        kinds.map(kind => {
          const candidates = documents.filter(document => document.version !== null);
          const current = evidence.find(item => item.kind === kind);
          const documentSelectId = `${id}-${kind}-document`;
          const attestationId = `${id}-${kind}-attestation`;
          return (
            <div key={kind} className="space-y-3 border-t pt-3">
              <h4 className="font-medium">{t(kind)}</h4>
              {current ? (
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
              ) : candidates.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('no_documents')}</p>
              ) : (
                <form
                  aria-label={t(kind)}
                  onSubmit={event => record(event, kind)}
                  className="space-y-3"
                >
                  <div className="space-y-2">
                    <Label htmlFor={documentSelectId}>{t('source_document')}</Label>
                    <select
                      id={documentSelectId}
                      name="documentId"
                      required
                      disabled={busy}
                      value={selected[kind] ?? ''}
                      onChange={event =>
                        setSelected(previous => ({ ...previous, [kind]: event.target.value }))
                      }
                      className="w-full min-w-0 rounded-md border bg-background p-2 text-sm"
                    >
                      <option value="" disabled>
                        {t('choose_document')}
                      </option>
                      {candidates.map(document => (
                        <option key={document.id} value={document.id}>
                          {document.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.attestation}>
                    <input
                      id={attestationId}
                      name="attestation"
                      type="checkbox"
                      required
                      disabled={busy}
                      checked={attestation(kind) !== null}
                      onChange={event => {
                        const documentId = selected[kind];
                        const version = versionOf(documentId);
                        setTicked(previous => ({
                          ...previous,
                          [kind]:
                            event.target.checked && documentId && version
                              ? { documentId, version }
                              : undefined,
                        }));
                      }}
                      className="mt-1"
                    />
                    <Label htmlFor={attestationId} className="text-sm leading-relaxed">
                      {t(
                        kind === 'vehicle_valuation_delta'
                          ? 'valuation_attestation'
                          : 'consent_attestation'
                      )}
                    </Label>
                  </div>
                  <Button type="submit" disabled={busy}>
                    {t(busy ? 'saving' : 'record')}
                  </Button>
                </form>
              )}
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
