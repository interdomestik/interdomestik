'use client';

import type { EvidenceCategory } from '@/features/claims/components/shared-evidence-upload-types';
import {
  EVIDENCE_FILE_ACCEPT,
  EVIDENCE_FORMAT_LABEL,
  validateEvidenceFile,
} from '@/features/claims/upload/evidence-file-policy';
import { evidenceUploadErrorMessage } from '@/features/claims/upload/evidence-upload-error';
import { Button, Card } from '@interdomestik/ui';
import { ArrowRight, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type ChangeEvent } from 'react';

import styles from './member-upload.module.css';

export type UploadChoice = Readonly<{
  category: EvidenceCategory;
  file: File | null;
}>;

const KINDS = [
  ['evidence', 'kindEvidence'],
  ['legal', 'kindLegal'],
] as const satisfies readonly (readonly [EvidenceCategory, string])[];

/** Step 1: what the document is and which file. Nothing leaves the device here. */
export function MemberUploadChoose({
  choice,
  refusal,
  onChange,
  onNext,
}: Readonly<{
  choice: UploadChoice;
  /** Why the server refused the file before; shown until another file is chosen. */
  refusal: string | null;
  onChange: (choice: UploadChoice) => void;
  onNext: () => void;
}>) {
  const t = useTranslations('claims.memberCase.upload');
  const tFile = useTranslations('evidence.fileUpload');
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const error = problem ?? refusal;
  const { file } = choice;

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    // The same file may be chosen again after a refusal.
    event.target.value = '';
    // A closed file window keeps the file that was there.
    if (!selected) return;
    const check = validateEvidenceFile(selected.name, selected.size, selected.type);
    if (!check.success) {
      const limit = 'limitMB' in check ? check.limitMB : 10;
      setProblem(evidenceUploadErrorMessage(check.error, tFile, limit));
      onChange({ ...choice, file: null });
      return;
    }
    setProblem(null);
    onChange({ ...choice, file: selected });
  };

  const describedBy = [`${id}-chosen`, `${id}-help`];
  if (error) describedBy.push(`${id}-error`);

  return (
    <form
      className="contents"
      noValidate
      onSubmit={event => {
        event.preventDefault();
        if (file) onNext();
        else {
          setProblem(current => current ?? t('fileMissing'));
          input.current?.focus();
        }
      }}
    >
      <fieldset className={styles.kinds}>
        <legend>{t('kind')}</legend>
        {KINDS.map(([value, label]) => (
          <label key={value} className={styles.kind}>
            <input
              type="radio"
              name={`${id}-kind`}
              value={value}
              checked={choice.category === value}
              onChange={() => onChange({ ...choice, category: value })}
            />
            {t(label)}
          </label>
        ))}
      </fieldset>

      <Card className={styles.panel}>
        <label id={`${id}-label`} htmlFor={`${id}-file`} className="font-semibold">
          {t('file')}
        </label>
        <input
          ref={input}
          id={`${id}-file`}
          className={styles.fileInput}
          type="file"
          accept={EVIDENCE_FILE_ACCEPT}
          aria-labelledby={`${id}-label`}
          aria-describedby={describedBy.join(' ')}
          aria-invalid={error ? true : undefined}
          onChange={pick}
        />
        <p id={`${id}-chosen`} aria-live="polite" data-testid="member-upload-chosen">
          {file ? (
            <>
              <span className="type-small">{t('chosen')}: </span>
              <strong>{file.name}</strong>
            </>
          ) : null}
        </p>
        <Button type="button" variant="outline" onClick={() => input.current?.click()}>
          <Upload aria-hidden="true" />
          {t(file ? 'chooseOther' : 'choose')}
        </Button>
        <p id={`${id}-help`} className="type-small">
          {tFile('help', { formats: EVIDENCE_FORMAT_LABEL })}
        </p>
        {error ? (
          <p id={`${id}-error`} className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </Card>

      <Button type="submit" size="xl" data-testid="member-upload-to-check">
        {t('check')}
        <ArrowRight aria-hidden="true" />
      </Button>
    </form>
  );
}
