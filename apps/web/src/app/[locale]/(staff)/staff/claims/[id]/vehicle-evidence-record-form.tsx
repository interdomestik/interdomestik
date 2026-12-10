'use client';

import { Button, Label } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import styles from './vehicle-transition-evidence.module.css';

export type VehicleEvidenceCandidate = { id: string; name: string; version: string };
export type VehicleEvidenceKind = 'vehicle_valuation_delta' | 'service_consent';

// The checkbox and its state live in a child keyed by kind, document and digest: any change of the
// selection or of the digest remounts it unchecked, so no earlier tick can come back (returning to
// an earlier document, a refresh that restores an earlier digest, reopening the form).
function Attestation({
  inputId,
  label,
  busy,
  pair,
  onTick,
}: Readonly<{
  inputId: string;
  label: string;
  busy: boolean;
  pair: { documentId: string; version: string };
  onTick: (pair: { documentId: string; version: string } | null) => void;
}>) {
  const [checked, setChecked] = useState(false);
  // The tick the form holds dies with the child that owns it.
  useEffect(() => () => onTick(null), [onTick]);
  return (
    <div className={styles.attestation}>
      <input
        id={inputId}
        name="attestation"
        type="checkbox"
        required
        disabled={busy}
        checked={checked}
        onChange={event => {
          setChecked(event.target.checked);
          onTick(event.target.checked ? pair : null);
        }}
        className="mt-1"
      />
      <Label htmlFor={inputId} className="text-sm leading-relaxed">
        {label}
      </Label>
    </div>
  );
}

export function VehicleEvidenceRecordForm({
  kind,
  candidates,
  busy,
  idPrefix,
  onRecord,
}: Readonly<{
  kind: VehicleEvidenceKind;
  candidates: readonly VehicleEvidenceCandidate[];
  busy: boolean;
  idPrefix: string;
  onRecord: (input: {
    kind: VehicleEvidenceKind;
    documentId: string;
    documentVersion: string;
  }) => void;
}>) {
  const t = useTranslations('agent-claims.claims.vehicleEvidence');
  const [selection, setSelection] = useState('');
  const tick = useRef<{ documentId: string; version: string } | null>(null);
  // A selection that is no longer an eligible candidate shows, and counts, as the placeholder.
  const chosen = candidates.find(candidate => candidate.id === selection);
  const setTick = useCallback((pair: { documentId: string; version: string } | null) => {
    tick.current = pair;
  }, []);
  const selectId = `${idPrefix}-${kind}-document`;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const bound = tick.current;
    const attested =
      chosen !== undefined && bound?.documentId === chosen.id && bound.version === chosen.version;
    if (!attested) {
      tick.current = null;
      onRecord({ kind, documentId: '', documentVersion: '' });
      return;
    }
    onRecord({ kind, documentId: bound.documentId, documentVersion: bound.version });
  }

  return (
    <form aria-label={t(kind)} onSubmit={submit} className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor={selectId}>{t('source_document')}</Label>
        <select
          id={selectId}
          name="documentId"
          required
          disabled={busy}
          value={chosen?.id ?? ''}
          onChange={event => {
            tick.current = null;
            setSelection(event.target.value);
          }}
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
      <Attestation
        key={`${kind}:${chosen?.id ?? ''}:${chosen?.version ?? ''}`}
        inputId={`${idPrefix}-${kind}-attestation`}
        label={t(
          kind === 'vehicle_valuation_delta' ? 'valuation_attestation' : 'consent_attestation'
        )}
        busy={busy}
        pair={{ documentId: chosen?.id ?? '', version: chosen?.version ?? '' }}
        onTick={setTick}
      />
      <Button type="submit" disabled={busy}>
        {t(busy ? 'saving' : 'record')}
      </Button>
    </form>
  );
}
