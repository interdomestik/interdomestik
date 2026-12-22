import { MEMBER_IMPORT_CLIENT_MAX_BYTES } from '@/actions/member-import/limits';
import {
  getStaffImportOutcome,
  listStaffImports,
  previewAssignedImport,
  submitMemberImport,
} from '@/actions/member-import/staff';
import { failed, LOST, viewerOf } from '@/components/membership/member-import-answers';
import type { ImportAnswer, ListAnswer, Original, Source } from './staff-import-contract';
import type { ImportRequest, Shown } from './staff-import-state';

// The four server requests of the staff import screen. Every answer, also a thrown one, becomes one
// closed value. What it means for the attempt is the reducer's decision.

function formOf({ file, entity, predecessor }: Source, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.set('file', file);
  form.set('entity', entity);
  if (predecessor) form.set('predecessor', predecessor.listId);
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}
const retained = ({ key, intent }: Original) => ({ key, intent });

export async function readImports(page: number): Promise<ListAnswer> {
  try {
    const answer = await listStaffImports({ page });
    if (!answer.success) return failed(answer.code);
    const viewer = answer.data ? viewerOf(answer.data) : null;
    return answer.data && viewer ? { status: 'listed', imports: answer.data, viewer } : LOST;
  } catch {
    return LOST;
  }
}

async function preview(form: FormData): Promise<ImportAnswer> {
  const answer = await previewAssignedImport(undefined, form);
  if (!answer.success) return failed(answer.code);
  const { data } = answer;
  const viewer = data ? viewerOf(data) : null;
  if (!data || !viewer) return LOST;
  if (data.status === 'format') return { status: 'format', preview: data.preview, viewer };
  if (data.status === 'eligible') return { status: 'eligible', ready: data, viewer };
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
async function check({ file, entity, predecessor }: Source): Promise<Performed> {
  if (file.size > MEMBER_IMPORT_CLIENT_MAX_BYTES) return { answer: TOO_LARGE };
  let copy: File;
  try {
    copy = new File([await file.arrayBuffer()], file.name, { type: file.type });
  } catch {
    return { answer: { status: 'failed', code: 'invalid' } };
  }
  const form = formOf({ file: copy, entity, predecessor }, { mode: 'new' });
  return { answer: await preview(form).catch(() => LOST), copy };
}

const renew = (original: Original) =>
  preview(formOf(original, { mode: 'renew', ...retained(original) }));

/** The read-only request that confirms a shown card for the present authority. */
async function verify(shown: Shown): Promise<Performed> {
  if (shown.at === 'blocked') return check(shown.source);
  if (shown.at === 'attempt') {
    const { attempt } = shown;
    return { answer: await (attempt.unresolved ? outcome(attempt) : renew(attempt)) };
  }
  return shown.kind === 'recorded'
    ? { answer: await outcome(shown.origin) }
    : { answer: await preview(formOf(shown.origin, { mode: 'new' })) };
}

export async function perform(request: ImportRequest): Promise<Performed> {
  if (request.kind === 'check') return check(request.source);
  try {
    switch (request.kind) {
      case 'submit':
        return { answer: await submit(request.original, request.proof) };
      case 'outcome':
        return { answer: await outcome(request.original) };
      case 'renew':
        return { answer: await renew(request.original) };
      case 'verify':
        return await verify(request.shown);
    }
  } catch {
    return { answer: LOST };
  }
}
