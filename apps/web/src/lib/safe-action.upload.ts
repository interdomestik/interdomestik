import { isOwnReadable, ownKeys, ownValue } from './safe-action.check-def';
import { invalid, type Invalid } from './safe-action.guard-outcome';
import { fileWithin } from './safe-action.output';
import { assertPristineObjectPrototype, isIntegrityError } from './safe-action.recheck';
import { ActionDefinitionError } from './safe-action.schema';

/** One required file field whose size is refused from metadata, before the private copy. */
export type UploadBound = Readonly<{ field: string; maxBytes: number }>;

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
  return Object.freeze({ field, maxBytes: Number(maxBytes) });
}
