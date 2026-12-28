import { isOwnReadable, ownKeys, ownValue } from './safe-action.check-def';
import { invalid, type Invalid } from './safe-action.guard-outcome';
import { fileKindMatches, fileWithin } from './safe-action.output';
import { assertPristineObjectPrototype, isIntegrityError } from './safe-action.recheck';
import { ActionDefinitionError } from './safe-action.schema';
import type { UploadFileKind } from './upload-file-kind';

/** Refuse one required file from its size and optional kind before the private copy. */
export type UploadBound = Readonly<{ field: string; maxBytes: number; accept?: UploadFileKind }>;

type Preflight = { kind: 'form'; fields: Record<string, unknown> } | Invalid;

/** Collects an opted-in form once: one bounded file in its field, and strings everywhere else. */
export function boundedForm(collect: () => Preflight, upload: UploadBound): Preflight {
  try {
    const form = collect();
    if (form.kind === 'invalid') return form;
    for (const key of ownKeys(form.fields)) {
      if (key !== upload.field && typeof ownValue(form.fields, key) !== 'string')
        return invalid(String(key));
    }
    const file = ownValue(form.fields, upload.field);
    if (!fileWithin(file, upload.maxBytes)) return invalid(upload.field, 'too_big');
    if (upload.accept && !fileKindMatches(file, upload.accept)) return invalid(upload.field);
    return form;
  } catch (error) {
    if (isIntegrityError(error)) throw error;
    assertPristineObjectPrototype();
    return invalid();
  }
}

// The upload bound as a fresh frozen record; undefined when the definition does not opt in.
export function readUpload(name: string, value: unknown): UploadBound | null {
  if (value === undefined) return null;
  const field = isOwnReadable(value) ? ownValue(value, 'field') : null;
  const maxBytes = isOwnReadable(value) ? ownValue(value, 'maxBytes') : null;
  if (
    typeof field !== 'string' ||
    !field ||
    !Number.isSafeInteger(maxBytes) ||
    Number(maxBytes) < 1
  )
    throw new ActionDefinitionError(name, 'upload must be { field, maxBytes }');
  const accept = ownValue(value, 'accept');
  if (accept === undefined) return Object.freeze({ field, maxBytes: Number(maxBytes) });
  const extension = isOwnReadable(accept) ? ownValue(accept, 'extension') : null;
  const mime = isOwnReadable(accept) ? ownValue(accept, 'mime') : null;
  if (
    typeof extension !== 'string' ||
    !/^\.[a-z0-9]+$/u.test(extension) ||
    typeof mime !== 'string' ||
    !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/u.test(mime)
  )
    throw new ActionDefinitionError(
      name,
      'upload accept must specify a file extension and MIME type'
    );
  return Object.freeze({
    field,
    maxBytes: Number(maxBytes),
    accept: Object.freeze({ extension, mime }),
  });
}
