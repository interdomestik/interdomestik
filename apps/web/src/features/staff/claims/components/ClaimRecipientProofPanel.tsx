'use client';

import { readCorrespondenceRecipientProof } from '@/actions/staff-claims/recipient-proof';
import { formatPilotDateTimeWithUtc } from '@/lib/utils/date';
import { Button, cn } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { registerErrorKey, type RegisterFailure } from './case-register-controls';
import {
  ClaimRecipientDispatchDetails,
  type RecipientProof,
  type RecipientProofReadResult,
} from './ClaimRecipientProofFields';
import { ClaimRecipientObservationForm } from './ClaimRecipientObservationForm';

type Selection = { id: string | null; open: (id: string) => void };
const ProofSelection = createContext<Selection | null>(null);

export function RecipientProofSelection({ children }: Readonly<{ children: ReactNode }>) {
  const [id, setId] = useState<string | null>(null);
  const selection = useMemo(() => ({ id, open: setId }), [id]);
  return <ProofSelection.Provider value={selection}>{children}</ProofSelection.Provider>;
}

export function useRecipientProofSelection() {
  return useContext(ProofSelection);
}

type Target = Readonly<{
  claimId: string;
  correspondenceId: string;
  documentNames: ReadonlyMap<string, string>;
  inboundPilot: boolean;
  standalone?: boolean;
}>;

type Editor = 'observation' | { correctsId: string; eventAt: string } | null;

function reconciledEditor(editor: Editor, result: RecipientProofReadResult): Editor {
  if (!editor || !result.success || !result.data) return editor;
  if (result.data.state === 'unknown') return null;
  if (editor === 'observation') return editor;
  return result.data.observations.some(row => row.id === editor.correctsId && row.active)
    ? editor
    : null;
}

function ObservationHistory({
  observations,
  names,
  onCorrect,
}: Readonly<{
  observations: RecipientProof['observations'];
  names: ReadonlyMap<string, string>;
  onCorrect?: (id: string, eventAt: string) => void;
}>) {
  const t = useTranslations('staff-correspondence');
  const locale = useLocale();
  if (observations.length === 0) return null;
  const observationIds = new Set(observations.map(row => row.id));
  const corrections = new Map(
    observations.flatMap(row => (row.correctsId ? [[row.correctsId, row] as const] : []))
  );
  return (
    <div className="grid gap-2">
      <h5 className="font-semibold">{t('proof.history')}</h5>
      <ol className="grid gap-2">
        {observations.map(row => {
          if (row.correctsId && observationIds.has(row.correctsId)) return null;
          const correction = corrections.get(row.id);
          return (
            <li key={row.id} className="grid gap-2 rounded-md border p-2 text-sm">
              <div className="flex flex-wrap gap-x-2 font-medium">
                <span>{t(`proof.${row.kind === 'correction' ? 'corrected' : row.kind}`)}</span>
                {correction && <span className="rounded border px-1">{t('proof.corrected')}</span>}
              </div>
              {correction && (
                <div className="grid gap-1">
                  <time dateTime={correction.eventAt}>
                    {formatPilotDateTimeWithUtc(correction.eventAt, locale, '', 'exact')}
                  </time>
                  <p className="whitespace-pre-wrap">{correction.correctionReason}</p>
                </div>
              )}
              <div
                className={cn('grid gap-1', correction && 'border-t pt-2 text-card-foreground/75')}
              >
                <time dateTime={row.eventAt}>
                  {formatPilotDateTimeWithUtc(row.eventAt, locale, '', 'exact')}
                </time>
                {row.evidenceDocumentId && (
                  <p>{names.get(row.evidenceDocumentId) ?? t('citedDocument')}</p>
                )}
                {row.receiptReference && <p>{row.receiptReference}</p>}
                {row.attestation && <p className="whitespace-pre-wrap">{row.attestation}</p>}
                {row.correctionReason && (
                  <p className="whitespace-pre-wrap">{row.correctionReason}</p>
                )}
              </div>
              {row.active && onCorrect && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 w-fit"
                  onClick={() => onCorrect(row.id, row.eventAt)}
                >
                  {t('proof.correct')}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function ClaimRecipientProofPanel({
  claimId,
  correspondenceId,
  documentNames,
  inboundPilot,
  standalone,
}: Target) {
  const t = useTranslations('staff-correspondence');
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [notice, setNotice] = useState<string>();
  const [read, setRead] = useState<{ attempt: number; result: RecipientProofReadResult }>();
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState(false);
  const result = read?.attempt === attempt ? read.result : undefined;
  const proof = result?.success ? result.data : undefined;
  const dispatch = proof?.state === 'unknown' ? undefined : proof;
  let error: string | undefined;
  if (result && !proof) {
    const key = result.success ? 'failed' : registerErrorKey(result.code ?? '');
    error = key === 'failed' ? 'readFailed' : key;
  }

  useEffect(() => {
    let current = true;
    function finish(result: RecipientProofReadResult) {
      if (!current) return;
      setEditor(value => reconciledEditor(value, result));
      setRead({ attempt, result });
    }
    void readCorrespondenceRecipientProof({ claimId, correspondenceId }).then(finish, () =>
      finish({ success: false, error: '' })
    );
    return () => {
      current = false;
    };
  }, [claimId, correspondenceId, attempt]);

  useLayoutEffect(() => {
    if (result) heading.current?.focus();
  }, [result]);

  function onSaved() {
    setSaved(true);
    setNotice(undefined);
    setEditor(null);
    setAttempt(value => value + 1);
  }

  function onFailure({ key, unconfirmed }: RegisterFailure) {
    const reconcile =
      unconfirmed || ['conflict', 'invalidState', 'forbidden', 'signIn'].includes(key);
    setNotice(reconcile ? key : undefined);
    if (reconcile) setAttempt(value => value + 1);
  }

  function openEditor(next: Editor) {
    setSaved(false);
    setNotice(undefined);
    setEditor(next);
  }

  function closeEditor() {
    setEditor(null);
    heading.current?.focus();
  }

  return (
    <section
      aria-labelledby={id}
      className="grid min-w-0 gap-3 rounded-md border bg-card p-3 [overflow-wrap:anywhere]"
      data-testid="recipient-proof"
    >
      <h4 id={id} ref={heading} tabIndex={-1} className="font-semibold">
        {t('proof.title')}
      </h4>
      <output className="text-sm" hidden={Boolean(result) && !saved}>
        {saved && t('feedback.saved')}
        {!result && <span className="ms-1">{t('feedback.loading')}</span>}
      </output>
      {notice && (
        <p role="alert" className="text-sm text-red-800">
          {t(`feedback.${notice}`)}
        </p>
      )}
      {error && (
        <>
          <p role="alert">{t(`feedback.${error}`)}</p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-fit"
            onClick={() => setAttempt(value => value + 1)}
          >
            {t('feedback.retry')}
          </Button>
        </>
      )}
      {proof?.state === 'unknown' && <p>{t('notRecorded')}</p>}
      {dispatch && (
        <>
          <ClaimRecipientDispatchDetails
            proof={dispatch}
            names={documentNames}
            standalone={standalone}
          />
          <ObservationHistory
            observations={dispatch.observations}
            names={documentNames}
            onCorrect={
              editor ? undefined : (correctsId, eventAt) => openEditor({ correctsId, eventAt })
            }
          />
          {!editor && (
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-11 w-full whitespace-normal"
              onClick={() => openEditor('observation')}
            >
              {t('proof.addObservation')}
            </Button>
          )}
        </>
      )}
      {editor && (
        <div hidden={!dispatch}>
          <ClaimRecipientObservationForm
            claimId={claimId}
            correspondenceId={correspondenceId}
            correctsId={editor === 'observation' ? undefined : editor.correctsId}
            correctsEventAt={editor === 'observation' ? null : editor.eventAt}
            inboundPilot={inboundPilot}
            onSaved={onSaved}
            onCancel={closeEditor}
            onFailure={onFailure}
            externalError={Boolean(notice)}
          />
        </div>
      )}
    </section>
  );
}

export function ClaimRecipientProofRow(target: Target) {
  const selection = useRecipientProofSelection();
  const t = useTranslations('staff-correspondence.proof');
  if (!selection) return null;
  if (selection.id === target.correspondenceId) return <ClaimRecipientProofPanel {...target} />;
  return (
    <Button
      type="button"
      variant="outline"
      className="min-h-11 w-fit max-w-full whitespace-normal"
      onClick={() => selection.open(target.correspondenceId)}
    >
      {t('title')}
    </Button>
  );
}
