import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { z } from 'zod';
import type { FixtureLabel } from './fixture.server';
import type { PriorPaidFormatPreview } from './prior-paid-preview';
import type { PreviewDiagnostics } from './preview-diagnostics';
import { freshnessPattern, intentPattern, viewerTag } from './proof.server';
import { id, Refusal, requireFact, type SyntheticEvidence } from './protocol.server';
import { memberImportTemplate } from './template';

// Strict inputs and answers of the staff portal. Answers carry no digest, assignment or evidence.
const original = {
  entity: id,
  bytes: z
    .instanceof(Uint8Array)
    .refine(bytes => bytes.byteLength <= memberImportTemplate.maxBytes)
    .transform(bytes => new Uint8Array(bytes)),
  predecessor: id.nullable(),
};
const retained = { ...original, key: z.uuid(), intent: z.string().regex(intentPattern) };
export const listSchema = z.strictObject({ page: z.number().int().min(1).max(50) });
export const previewSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('new'), ...original }),
  z.strictObject({ mode: z.literal('renew'), ...retained }),
]);
export const submitSchema = z.strictObject({
  ...retained,
  proof: z.string().regex(freshnessPattern),
  verified: z.literal(true),
});
export const outcomeSchema = z.strictObject(retained);
export type Retained = z.output<typeof outcomeSchema>;

export type StaffImportFailure = Refusal['code'];
export type StaffImportResult<T> =
  Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; code: StaffImportFailure }>;
export type RecordedImport = Readonly<{
  /** `existing_upload` is the same content under another key; the attempted key has no receipt. */
  status: 'recorded' | 'existing_upload';
  lists: readonly Readonly<{ listId: string; recorded: string; current: string }>[];
}>;
export type StaffImportPreview =
  | RecordedImport
  | Readonly<{ status: 'format'; preview: PreviewDiagnostics | PriorPaidFormatPreview }>
  | Readonly<{
      status: 'eligible';
      key: string;
      intent: string;
      proof: string;
      expiresAt: number;
      groups: readonly Readonly<{ position: number; rowCount: number; label: FixtureLabel }>[];
    }>;
export type PortalContext = Readonly<{
  authority: TenantAuthority;
  /** Identifier of the live session the caller just read; tokens bind to it. */
  session: string;
  /** Fresh session and active-tenant facts for that same session. */
  live: SyntheticEvidence['live'];
}>;

export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  requireFact(parsed.success, 'invalid');
  return parsed.data;
}

/** On every success of both portals. A refusal has none. See `viewerTag`. */
export type Viewed = Readonly<{ viewer: string }>;

/** The one place where an operation of either portal becomes an answer. */
export function answers({ authority, session }: PortalContext) {
  const viewer = viewerTag(authority, session);
  return async function settled<T extends object>(
    work: () => Promise<T>
  ): Promise<StaffImportResult<T & Viewed>> {
    try {
      // Before the work: a missing key can never turn a committed write into a refusal.
      requireFact(viewer, 'import_unavailable');
      const value = await work();
      return { ok: true, value: { ...value, viewer } };
    } catch (error) {
      return { ok: false, code: error instanceof Refusal ? error.code : 'import_unavailable' };
    }
  };
}

export const recorded = (
  lists: readonly { listId: string; recorded: string; current: string }[],
  status: RecordedImport['status'] = 'recorded'
): RecordedImport => ({
  status,
  lists: lists.map(({ listId, recorded: effect, current }) => ({
    listId,
    recorded: effect,
    current,
  })),
});
