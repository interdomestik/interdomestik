import {
  MEMBER_IMPORT_CLIENT_MAX_BYTES,
  MEMBER_IMPORT_FILE_KIND,
} from '@/actions/member-import/limits';
import {
  getStaffImportOutcome,
  listStaffImports,
  previewAssignedImport,
  submitMemberImport,
} from '@/actions/member-import/staff';
import { failed, LOST, viewerOf } from '@/components/membership/member-import-answers';
import { openSealed } from '@/components/membership/member-import-sealed';
import { matchesUploadFileKind } from '@/lib/upload-file-kind';
import type { ImportAnswer, ListAnswer, Named, Original, Source } from './staff-import-contract';
import type { ImportRequest } from './staff-import-state';

// The four server requests of the staff import screen. Every answer, also a thrown one, becomes one
// closed value. What it means for the attempt is the reducer's decision.

type Sheet = Pick<Original, 'file' | 'entity' | 'predecessor'>;
function formOf({ file, entity, predecessor }: Sheet, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.set('file', file);
  form.set('entity', entity);
  if (predecessor) form.set('predecessor', predecessor);
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}
const retained = ({ key, intent }: Original) => ({ key, intent });

export async function readImports(page: number): Promise<ListAnswer> {
  try {
    const answer = await listStaffImports({ page });
    if (!answer.success) return failed(answer.code);
    const viewer = answer.data ? viewerOf(answer.data) : null;
    return answer.data && viewer ? { status: 'listed', lists: answer.data, viewer } : LOST;
  } catch {
    return LOST;
  }
}

async function preview(form: FormData, original: Named | null): Promise<ImportAnswer> {
  const answer = await previewAssignedImport(undefined, form);
  if (!answer.success) return failed(answer.code);
  const { data } = answer;
  const viewer = data ? viewerOf(data) : null;
  if (!data || !viewer) return LOST;
  if (data.status === 'format') return { status: 'format', preview: data.preview, viewer };
  if (data.status === 'eligible') return { status: 'eligible', ready: data, original, viewer };
  const kind = data.status === 'recorded' ? 'recorded' : 'existing';
  return { status: 'found', kind, lists: data.lists, viewer };
}

async function submit(original: Original, proof: string): Promise<ImportAnswer> {
  const form = formOf(original, { ...retained(original), proof, verified: 'yes' });
  const answer = await submitMemberImport(undefined, form);
  if (!answer.success) return failed(answer.code);
  const viewer = answer.data ? viewerOf(answer.data) : null;
  if (!answer.data || !viewer) return LOST;
  const kind = answer.data.status === 'recorded' ? 'recorded' : 'existing';
  return { status: 'found', kind, lists: answer.data.lists, viewer };
}

async function outcome(original: Original): Promise<ImportAnswer> {
  const answer = await getStaffImportOutcome(undefined, formOf(original, retained(original)));
  if (!answer.success) return failed(answer.code);
  const { data } = answer;
  const viewer = data ? viewerOf(data) : null;
  if (!data || !viewer) return LOST;
  if (data.status === 'unknown') return { status: 'unknown', viewer };
  const kind = data.status === 'recorded' ? 'recorded' : 'existing';
  return { status: 'found', kind, lists: data.lists, viewer };
}

const TOO_LARGE: ImportAnswer = {
  status: 'format',
  preview: { ok: false, lines: [{ line: 1, issues: [{ code: 'limit' }] }] },
  viewer: null,
};
type Performed = Readonly<{ answer: ImportAnswer; copy?: File }>;

/** Reads the chosen file once. A later change or loss of the file on disk cannot end a recovery. */
async function check(
  { file, entity, predecessor }: Source,
  maySend: () => boolean
): Promise<Performed | null> {
  if (file.size > MEMBER_IMPORT_CLIENT_MAX_BYTES) return { answer: TOO_LARGE };
  if (!matchesUploadFileKind(file.name, file.type, MEMBER_IMPORT_FILE_KIND))
    return { answer: { status: 'failed', code: 'invalid' } };
  let copy: File;
  try {
    const bytes = await file.arrayBuffer();
    if (!maySend()) return null;
    copy = new File([bytes], file.name, { type: MEMBER_IMPORT_FILE_KIND.mime });
  } catch {
    return { answer: { status: 'failed', code: 'invalid' } };
  }
  const sheet = { file: copy, entity, predecessor: predecessor?.listId ?? null };
  const form = formOf(sheet, { mode: 'new' });
  if (!maySend()) return null;
  const answer = await preview(form, null).catch(() => LOST);
  return { answer, copy };
}

/** The only answer that brings the name of an earlier file back, and only for its own epoch. */
function renew(original: Original): Promise<ImportAnswer> {
  const { file, entity, predecessor } = original;
  const form = formOf(original, { mode: 'renew', ...retained(original) });
  return preview(form, { fileName: file.name, entity, predecessor });
}

export async function perform(
  request: ImportRequest,
  maySend: () => boolean
): Promise<Performed | null> {
  if (!maySend()) return null;
  if (request.kind === 'check') return check(request.source, maySend);
  const original = openSealed(request.sent);
  try {
    switch (request.kind) {
      case 'write':
        return { answer: await submit(original, request.proof) };
      case 'outcome':
        return { answer: await outcome(original) };
      case 'renew':
        return { answer: await renew(original) };
    }
  } catch {
    return { answer: LOST };
  }
}
