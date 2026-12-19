import { LOCALES } from '@/i18n/locales';
import {
  EVIDENCE_PREFIX_BYTES,
  EVIDENCE_TAIL_BYTES,
  evidenceSignatureMatches,
  validateEvidenceFile,
} from '@interdomestik/domain-claims/claims/evidence-file-policy';
import { z } from 'zod';

import { actionFailure, type ActionFailure } from './safe-action.failure';
import { assertPristineObjectPrototype, buildInputGuard } from './safe-action.guard';
import { checkControlFlow } from './safe-action.recheck';
import { readBytes } from './safe-route.input';

const FILE_LIMIT = 4 * 1024 * 1024;
const ENVELOPE_LIMIT = FILE_LIMIT + 65_536;
const INVALID = actionFailure('VALIDATION_ERROR');
const TOO_LARGE = actionFailure('PAYLOAD_TOO_LARGE');
const media =
  /^multipart\/form-data[ \t]*;[ \t]*boundary=(?:"([a-z0-9'()+_,.\/:=? -]{1,70})"|([a-z0-9'+_.-]{1,70}))$/iu;

export function multipartMedia(headers: Headers) {
  const match = media.exec(headers.get('content-type') ?? '');
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary || boundary.endsWith(' ')) return null;
  return 'multipart/form-data; boundary="' + boundary + '"';
}

const formSchema = z.strictObject({
  file: z.file(),
  claimId: z.string().optional(),
  locale: z.enum(LOCALES),
  category: z.enum(['evidence', 'legal']),
  informationRequestId: z.uuid().optional(),
  aiExtractionConsentGranted: z.enum(['true', 'false']).optional(),
});
type Fields = z.output<typeof formSchema>;
export type MultipartBody = Omit<Fields, 'claimId' | 'aiExtractionConsentGranted'> & {
  aiExtractionConsentGranted: boolean;
};

const guard = buildInputGuard(formSchema, {
  operation: 'multipart.evidence',
  basisKind: 'self',
  form: true,
  subjectFrom: null,
});

async function validFile(file: File) {
  const { name, size, type } = file;
  if (
    name.includes('..') ||
    /[\/\\\p{Cc}]/u.test(name) ||
    !name.slice(0, name.lastIndexOf('.')).trim()
  ) {
    return false;
  }
  const validation = validateEvidenceFile(name, size, type);
  if (!validation.success || validation.format.mimeType !== type.split(';', 1)[0].trim())
    return false;
  const offset = Math.max(0, size - EVIDENCE_TAIL_BYTES);
  const prefix = new Uint8Array(await file.slice(0, EVIDENCE_PREFIX_BYTES).arrayBuffer());
  const tail = ['docx', 'xlsx'].includes(validation.format.signature)
    ? { offset, bytes: new Uint8Array(await file.slice(offset).arrayBuffer()) }
    : undefined;
  return evidenceSignatureMatches(validation.format, prefix, tail);
}

async function boundedForm(request: Request, contentType: string) {
  const length = request.headers.get('content-length');
  if (length !== null && !/^\d+$/u.test(length)) return INVALID;
  if (Number(length) > ENVELOPE_LIMIT) return TOO_LARGE;
  if (!request.body) return INVALID;
  try {
    const bytes = await readBytes(request.body, ENVELOPE_LIMIT);
    assertPristineObjectPrototype();
    if (!bytes) return TOO_LARGE;
    const form = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData();
    return { form, wrongLength: length !== null && bytes.byteLength !== Number(length) };
  } catch (error) {
    checkControlFlow(error);
    return INVALID;
  }
}

export async function readMultipart(
  request: Request,
  contentType: string,
  claimId: string
): Promise<{ body: MultipartBody } | { failure: ActionFailure; locale?: string }> {
  const parsed = await boundedForm(request, contentType);
  assertPristineObjectPrototype();
  if (!('form' in parsed)) return { failure: parsed };
  const { form, wrongLength } = parsed;
  // Form actions ignore framework fields. A writing route permits only its declared keys.
  for (const key of form.keys()) {
    if (!guard.fieldKind([key])) return { failure: INVALID };
  }
  const result = await guard.run(form, true);
  assertPristineObjectPrototype();
  if (result.kind === 'thrown') throw result.error;
  if (result.kind !== 'value') return { failure: INVALID };
  const { claimId: repeated, aiExtractionConsentGranted, ...fields } = result.value as Fields;
  if (fields.file.size > FILE_LIMIT) return { failure: TOO_LARGE, locale: fields.locale };
  if (wrongLength) return { failure: INVALID };
  if (repeated !== undefined && repeated !== claimId) return { failure: actionFailure('CONFLICT') };
  if (!(await validFile(fields.file))) return { failure: INVALID };
  return { body: { ...fields, aiExtractionConsentGranted: aiExtractionConsentGranted === 'true' } };
}
