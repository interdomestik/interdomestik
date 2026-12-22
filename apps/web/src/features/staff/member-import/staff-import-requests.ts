import { MEMBER_IMPORT_CLIENT_MAX_BYTES } from '@/actions/member-import/limits';
import {
  getStaffImportOutcome,
  previewAssignedImport,
  submitMemberImport,
} from '@/actions/member-import/staff';

// The four requests of the staff import screen and the phase each answer leads to. No React here:
// a phase never claims "nothing was submitted" while a dispatched request is unconfirmed.

type PreviewAnswer = Awaited<ReturnType<typeof previewAssignedImport>>;
type Preview = NonNullable<Extract<PreviewAnswer, { success: true }>['data']>;
export type Eligible = Extract<Preview, { status: 'eligible' }>;
export type FormatPreview = Extract<Preview, { status: 'format' }>['preview'];
type Lists = Extract<Preview, { status: 'recorded' | 'existing_upload' }>['lists'];
export type Selection = Readonly<{ file: File; entity: string; predecessor: string }>;
/** The retained original request. It lives in component memory only. */
export type Attempt = Selection & Readonly<{ key: string; intent: string; dispatched: boolean }>;
export type ResultCode =
  | 'recorded'
  | 'existing'
  | 'unknown'
  | 'stillUnknown'
  | 'stale'
  | 'conflict'
  | 'refused'
  | 'unavailable'
  | 'invalid'
  | 'failed';
export type Phase =
  | Readonly<{ kind: 'idle' | 'noFile' }>
  | Readonly<{ kind: 'busy'; work: 'checking' | 'submitting' | 'checkingOutcome' }>
  | Readonly<{ kind: 'format'; preview: FormatPreview }>
  | Readonly<{ kind: 'eligible'; attempt: Attempt; ready: Eligible }>
  | Readonly<{ kind: 'result'; code: ResultCode; attempt: Attempt | null; lists: Lists }>;
export const REFUSED: ReadonlySet<string> = new Set([
  'NOT_FOUND',
  'FORBIDDEN',
  'UNAUTHORIZED',
  'MISSING_TENANT',
]);
export const result = (
  code: ResultCode,
  attempt: Attempt | null = null,
  lists: Lists = []
): Phase => ({
  kind: 'result',
  code,
  attempt,
  lists,
});

function failureCode(code: string | undefined): ResultCode {
  if (code === 'IMPORT_PROOF_STALE') return 'stale';
  if (code === 'IMPORT_CONFLICT') return 'conflict';
  if (code === 'IMPORT_OUTCOME_UNKNOWN') return 'unknown';
  if (code === 'SERVICE_UNAVAILABLE') return 'unavailable';
  if (code === 'VALIDATION_ERROR') return 'invalid';
  return code && REFUSED.has(code) ? 'refused' : 'failed';
}

function requestForm({ file, entity, predecessor }: Selection, fields: Record<string, string>) {
  const form = new FormData();
  form.set('file', file);
  form.set('entity', entity);
  if (predecessor) form.set('predecessor', predecessor);
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

function fromPreview(preview: Preview, selection: Selection, dispatched: boolean): Phase {
  if (preview.status === 'format') return { kind: 'format', preview: preview.preview };
  if (preview.status === 'eligible') {
    const { key, intent } = preview;
    return { kind: 'eligible', ready: preview, attempt: { ...selection, key, intent, dispatched } };
  }
  return result(preview.status === 'recorded' ? 'recorded' : 'existing', null, preview.lists);
}

export async function preview(selection: Selection): Promise<Phase> {
  if (selection.file.size > MEMBER_IMPORT_CLIENT_MAX_BYTES) {
    return {
      kind: 'format',
      preview: { ok: false, lines: [{ line: 1, issues: [{ code: 'limit' }] }] },
    };
  }
  try {
    const answer = await previewAssignedImport(undefined, requestForm(selection, { mode: 'new' }));
    if (answer.success)
      return answer.data ? fromPreview(answer.data, selection, false) : result('failed');
    return result(failureCode(answer.code));
  } catch {
    return result('failed');
  }
}

export async function renew(attempt: Attempt): Promise<Phase> {
  const { key, intent, dispatched } = attempt;
  // While an earlier dispatch is unconfirmed, a failed renewal cannot say that nothing happened.
  const unresolved = (code: ResultCode) =>
    dispatched && (code === 'unavailable' || code === 'failed' || code === 'unknown')
      ? 'stillUnknown'
      : code;
  try {
    const answer = await previewAssignedImport(
      undefined,
      requestForm(attempt, { mode: 'renew', key, intent })
    );
    if (answer.success && answer.data) return fromPreview(answer.data, attempt, dispatched);
    return result(unresolved(answer.success ? 'failed' : failureCode(answer.code)), attempt);
  } catch {
    return result(unresolved('failed'), attempt);
  }
}

export async function submit(before: Attempt, proof: string): Promise<Phase> {
  const attempt = { ...before, dispatched: true };
  const { key, intent } = attempt;
  try {
    const answer = await submitMemberImport(
      undefined,
      requestForm(attempt, { key, intent, proof, verified: 'yes' })
    );
    if (answer.success && answer.data) {
      const { status, lists } = answer.data;
      return result(status === 'recorded' ? 'recorded' : 'existing', null, lists);
    }
    const code = answer.success ? 'failed' : failureCode(answer.code);
    // An unclassified server failure after dispatch leaves the write unconfirmed.
    if (code === 'failed') return result('unknown', attempt);
    // A refused retry says nothing about the attempt that is still unconfirmed.
    const open = before.dispatched && (code === 'unavailable' || code === 'stale');
    return result(open ? 'stillUnknown' : code, attempt);
  } catch {
    return result('unknown', attempt);
  }
}

export async function checkOutcome(attempt: Attempt): Promise<Phase> {
  const { key, intent } = attempt;
  try {
    const answer = await getStaffImportOutcome(undefined, requestForm(attempt, { key, intent }));
    if (answer.success && answer.data && answer.data.status !== 'unknown') {
      const { status, lists } = answer.data;
      return result(status === 'recorded' ? 'recorded' : 'existing', null, lists);
    }
    const code = answer.success ? 'stillUnknown' : failureCode(answer.code);
    return result(code === 'refused' || code === 'conflict' ? code : 'stillUnknown', attempt);
  } catch {
    return result('stillUnknown', attempt);
  }
}

/** An expired preview. After an earlier dispatch the outcome stays open, not "nothing submitted". */
export const expired = (attempt: Attempt): Phase =>
  result(attempt.dispatched ? 'stillUnknown' : 'stale', attempt);

/** A dispatched request whose effect nobody has confirmed yet, also while its renewal is shown. */
export const isUnconfirmed = (phase: Phase): boolean =>
  (phase.kind === 'eligible' && phase.attempt.dispatched) ||
  (phase.kind === 'result' &&
    phase.attempt?.dispatched === true &&
    (phase.code === 'unknown' || phase.code === 'stillUnknown'));
