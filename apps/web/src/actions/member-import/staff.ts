'use server';

import {
  actionFailure,
  defineAction,
  defineFormAction,
  type ActionFailure,
  type ProtectedActionContext,
} from '@/lib/safe-action';
import type {
  StaffImportPortal,
  StaffImportResult,
} from '@interdomestik/domain-membership-billing/member-import/portal';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';
import { MEMBER_IMPORT_CLIENT_MAX_BYTES, MEMBER_IMPORT_FILE_KIND } from './limits';
import { openStaffImports } from './synthetic-context.server';

const basis = { kind: 'role', roles: [ROLES.staff] } as const;
const upload = {
  field: 'file',
  maxBytes: MEMBER_IMPORT_CLIENT_MAX_BYTES,
  accept: MEMBER_IMPORT_FILE_KIND,
};
const selector = z.string().min(1).max(255);
const token = z.string().min(1).max(200);

function refuse(code: Exclude<StaffImportResult<unknown>, { ok: true }>['code']): ActionFailure {
  switch (code) {
    case 'invalid':
      return actionFailure('VALIDATION_ERROR');
    case 'forbidden':
      // An out-of-scope entity, list or predecessor reads like one that does not exist.
      return actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
    case 'stale':
      return actionFailure('IMPORT_PROOF_STALE');
    case 'conflict':
      return actionFailure('IMPORT_CONFLICT');
    case 'unknown':
      return actionFailure('IMPORT_OUTCOME_UNKNOWN');
    case 'import_unavailable':
      return actionFailure('SERVICE_UNAVAILABLE');
  }
}

async function withPortal<T>(
  ctx: ProtectedActionContext,
  work: (portal: StaffImportPortal) => Promise<StaffImportResult<T>>
): Promise<T | ActionFailure> {
  const portal = await openStaffImports(ctx);
  if (portal === 'forbidden') return refuse('forbidden');
  if (portal === 'unavailable') return refuse('import_unavailable');
  const result = await work(portal);
  return result.ok ? result.value : refuse(result.code);
}

// Held in memory for this request only; the bytes are neither stored nor logged.
const bytesOf = async (file: File) => new Uint8Array(await file.arrayBuffer());

const list = defineAction({
  name: 'memberImport.staffList',
  basis,
  subject: { type: 'none' },
  readOnlySession: true,
  input: z.strictObject({ page: z.number().int().min(1).max(50) }),
  handler: (input, ctx) => withPortal(ctx, portal => portal.list(input)),
});

const preview = defineFormAction({
  name: 'memberImport.staffPreview',
  basis,
  subject: { type: 'none' },
  readOnlySession: true,
  upload,
  input: z.strictObject({
    file: z.file().max(MEMBER_IMPORT_CLIENT_MAX_BYTES),
    mode: z.enum(['new', 'renew']),
    entity: selector,
    predecessor: selector.optional(),
    key: token.optional(),
    intent: token.optional(),
  }),
  handler: ({ file, predecessor, ...input }, ctx) =>
    withPortal(ctx, async portal =>
      portal.preview({ ...input, predecessor: predecessor ?? null, bytes: await bytesOf(file) })
    ),
});

const submit = defineFormAction({
  name: 'memberImport.staffSubmit',
  basis,
  subject: { type: 'none' },
  readOnlySession: true,
  upload,
  input: z.strictObject({
    file: z.file().max(MEMBER_IMPORT_CLIENT_MAX_BYTES),
    entity: selector,
    predecessor: selector.optional(),
    key: token,
    intent: token,
    proof: token,
    verified: z.literal('yes'),
  }),
  handler: ({ file, predecessor, entity, key, intent, proof }, ctx) =>
    withPortal(ctx, async portal =>
      portal.submit({
        entity,
        key,
        intent,
        proof,
        verified: true,
        predecessor: predecessor ?? null,
        bytes: await bytesOf(file),
      })
    ),
});

const outcome = defineFormAction({
  name: 'memberImport.staffOutcome',
  basis,
  subject: { type: 'none' },
  readOnlySession: true,
  upload,
  input: z.strictObject({
    file: z.file().max(MEMBER_IMPORT_CLIENT_MAX_BYTES),
    entity: selector,
    predecessor: selector.optional(),
    key: token,
    intent: token,
  }),
  handler: ({ file, predecessor, ...input }, ctx) =>
    withPortal(ctx, async portal =>
      portal.outcome({ ...input, predecessor: predecessor ?? null, bytes: await bytesOf(file) })
    ),
});

/** Assigned entities and one page of the actor's own synthetic submissions. */
export async function listStaffImports(input: { page: number }) {
  return list(input);
}

/** Read-only check of an assigned upload, or a fresh proof for the original request. */
export async function previewAssignedImport(previous: unknown, formData: FormData) {
  return preview(previous, formData);
}

/** Self-verified atomic submission. An exact replay returns the recorded receipt. */
export async function submitMemberImport(previous: unknown, formData: FormData) {
  return submit(previous, formData);
}

/** Reconciles the original request with its recorded receipt; never claims a rollback. */
export async function getStaffImportOutcome(previous: unknown, formData: FormData) {
  return outcome(previous, formData);
}
