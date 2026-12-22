import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { isTenantAuthority, readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { executeImport, openScope } from './commands.server';
import {
  completePopulation,
  fixtureEvidence,
  registeredFixture,
  type FixtureLabel,
  type ImportFixture,
} from './fixture.server';
import type { PreviewDiagnostics } from './preview-diagnostics';
import {
  freshnessPattern,
  intentPattern,
  issueFreshness,
  issueIntent,
  readIntent,
  requireFreshness,
  shownGroups,
} from './proof.server';
import {
  id,
  Refusal,
  requireFact,
  type PortalCheck,
  type PortalGroup,
  type Scope,
  type SyntheticEvidence,
} from './protocol.server';
import { memberImportTemplate } from './template';

const original = {
  entity: id,
  bytes: z
    .instanceof(Uint8Array)
    .refine(bytes => bytes.byteLength <= memberImportTemplate.maxBytes)
    .transform(bytes => new Uint8Array(bytes)),
  predecessor: id.nullable(),
};
const retained = { ...original, key: z.uuid(), intent: z.string().regex(intentPattern) };
const listSchema = z.strictObject({ page: z.number().int().min(1).max(50) });
const previewSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('new'), ...original }),
  z.strictObject({ mode: z.literal('renew'), ...retained }),
]);
const submitSchema = z.strictObject({
  ...retained,
  proof: z.string().regex(freshnessPattern),
  verified: z.literal(true),
});
const outcomeSchema = z.strictObject(retained);
type Retained = z.output<typeof outcomeSchema>;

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
  | Readonly<{ status: 'format'; preview: PreviewDiagnostics }>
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

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  requireFact(parsed.success, 'invalid');
  return parsed.data;
}

async function settled<T>(work: () => Promise<T>): Promise<StaffImportResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return { ok: false, code: error instanceof Refusal ? error.code : 'import_unavailable' };
  }
}

const recorded = (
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

/** Four staff operations over one closed fixture. Internal: applications use `portal.ts`. */
export function staffImportPortal(context: PortalContext, fixture: ImportFixture) {
  const { authority, session } = context;
  const provider = fixtureEvidence(fixture, context.live);

  async function open<Q extends { entity: string }>(q: Q) {
    requireFact(session.trim(), 'forbidden');
    requireFact(
      fixture.entities.some(entity => entity.id === q.entity),
      'forbidden'
    );
    const { scope } = await openScope(authority, provider, () => ({ role: 'staff', q }));
    requireFact(scope.tenant === fixture.tenant, 'forbidden');
    return scope;
  }

  /**
   * `verify` runs on the population read after the waits of the attempt, before any insert. A
   * refusal recorded here precedes every write, so the attempt certainly had no effect.
   */
  function check(
    s: Scope,
    predecessor: string | null,
    verify?: (portal: PortalCheck, groups: readonly PortalGroup[]) => void
  ) {
    let refusal: Refusal | null = null;
    function comparison(groups: readonly PortalGroup[]) {
      const { sources, capacity } = completePopulation(fixture, s.mac, portal.population);
      verify?.(portal, groups);
      const years = new Set(groups.map(group => group.target.year));
      return { sources, capacity: capacity.filter(item => years.has(item.companyYear)) };
    }
    const portal: PortalCheck = {
      predecessor,
      population: null,
      compare(replay, groups) {
        const observation = 'principal-transaction';
        try {
          const { sources, capacity } = comparison(groups);
          const sourcePopulation = sources.map(({ key, reservations }) => ({
            key,
            reservationCount: reservations.length,
          }));
          return {
            expected: { observation, sourcePopulation },
            observed: { observation, replay, sources, capacity },
          };
        } catch (error) {
          refusal = error instanceof Refusal ? error : new Refusal('import_unavailable');
          throw refusal;
        }
      },
    };
    return { portal, refusal: () => refusal };
  }

  // Load database access only after configuration, input and session checks.
  const reads = () => import('./portal-reads.server');

  async function retainedRequest(q: Retained) {
    const s = await open(q);
    const request = { key: q.key, file: s.mac('file', q.bytes), predecessor: q.predecessor };
    const intent = readIntent(s, session, request, q.intent);
    /** An incomplete or failed read proves neither a commit nor a rollback. */
    const exact = async () => {
      const { readRecorded } = await reads();
      try {
        return await readRecorded(s, fixture, request, intent);
      } catch (error) {
        if (error instanceof Refusal && error.code === 'forbidden') throw error;
        throw new Refusal('unknown');
      }
    };
    /** Looks once more before a negative answer: an overlapping write may have committed. */
    const orRecorded = async (error: unknown) => {
      const found = await exact();
      if (found) return recorded(found);
      throw error;
    };
    return { s, request, intent, exact, orRecorded };
  }

  async function evaluate(
    s: Scope,
    q: { bytes: Uint8Array; predecessor: string | null },
    request: { key: string; file: string }
  ) {
    const { evaluateUpload } = await reads();
    const { portal } = check(s, q.predecessor);
    return evaluateUpload({ ...s, portal }, fixture, { ...request, bytes: q.bytes });
  }
  type Eligible = Extract<Awaited<ReturnType<typeof evaluate>>, { status: 'eligible' }>;

  function eligible(
    s: Scope,
    key: string,
    intent: string,
    { shown, at, groups }: Eligible
  ): StaffImportPreview {
    return {
      status: 'eligible',
      key,
      intent,
      ...issueFreshness(s, intent, shown, at),
      groups: groups.map(({ position, rowCount, label }) => {
        requireFact(label, 'import_unavailable');
        return { position, rowCount, label };
      }),
    };
  }

  async function previewNew(
    q: Extract<z.output<typeof previewSchema>, { mode: 'new' }>
  ): Promise<StaffImportPreview> {
    const s = await open(q);
    const request = {
      key: randomUUID(),
      file: s.mac('file', q.bytes),
      predecessor: q.predecessor,
    };
    const result = await evaluate(s, q, request);
    if (result.status === 'format') return result;
    if (result.status === 'existing_upload') return recorded(result.lists, 'existing_upload');
    return eligible(s, request.key, issueIntent(s, session, request, result.shown), result);
  }

  async function renew(q: Retained): Promise<StaffImportPreview> {
    const { s, request, intent, exact, orRecorded } = await retainedRequest(q);
    const found = await exact();
    if (found) return recorded(found);
    try {
      const result = await evaluate(s, q, request);
      if (result.status === 'format') {
        // The sheet may have expired while an earlier attempt was still committing.
        const own = await exact();
        return own ? recorded(own) : result;
      }
      requireFact(result.status === 'eligible' && intent.binds(result.shown));
      return eligible(s, q.key, intent.token, result);
    } catch (error) {
      return orRecorded(error);
    }
  }

  async function submit(q: z.output<typeof submitSchema>): Promise<RecordedImport> {
    const { s, request, intent, exact, orRecorded } = await retainedRequest(q);
    const found = await exact();
    if (found) return recorded(found);

    let predecessors: (string | null)[];
    try {
      const result = await evaluate(s, q, request);
      requireFact(result.status !== 'format', 'invalid');
      if (result.status === 'existing_upload') {
        // The exact key wins: this may be its own commit, which landed after the first read.
        const own = await exact();
        return own ? recorded(own) : recorded(result.lists, 'existing_upload');
      }
      requireFact(intent.binds(result.shown));
      requireFreshness(s, intent.token, result.shown, q.proof, result.at);
      predecessors = result.shown.map(group => group.previous);
    } catch (error) {
      return orRecorded(error);
    }

    const { portal, refusal } = check(s, q.predecessor, (current, groups) => {
      const shown = shownGroups(s.entity, current, groups);
      requireFact(intent.binds(shown));
      requireFact(current.population, 'import_unavailable');
      requireFreshness(s, intent.token, shown, q.proof, current.population.at);
    });
    const { entity, key, bytes } = q;
    const result = await executeImport(
      authority,
      provider,
      { operation: 'submit', entity, key, bytes, predecessors },
      portal
    );
    if (result.ok) {
      // S2a may answer from an earlier upload of the same content. Only the exact key is `recorded`.
      const own = await exact();
      return own ? recorded(own) : recorded(result.lists, 'existing_upload');
    }
    // Without a refusal of its own, an unavailable answer after dispatch leaves the write unknown.
    const code = result.code === 'import_unavailable' && !refusal() ? 'unknown' : result.code;
    return orRecorded(new Refusal(code));
  }

  return {
    list: (input: unknown) =>
      settled(async () => {
        const { page } = parse(listSchema, input);
        const s = await open({ entity: fixture.entities[0].id });
        const { readStaffImports } = await reads();
        return readStaffImports(s, fixture, page);
      }),
    preview: (input: unknown) =>
      settled(async () => {
        const q = parse(previewSchema, input);
        return q.mode === 'new' ? previewNew(q) : renew(q);
      }),
    submit: (input: unknown) => settled(async () => submit(parse(submitSchema, input))),
    outcome: (input: unknown) =>
      settled(async (): Promise<RecordedImport | Readonly<{ status: 'unknown' }>> => {
        const { exact } = await retainedRequest(parse(outcomeSchema, input));
        const found = await exact();
        return found ? recorded(found) : { status: 'unknown' };
      }),
  };
}

export type StaffImportPortal = ReturnType<typeof staffImportPortal>;

/** Null for every tenant outside the registered synthetic population. */
export function openStaffImportPortal(context: PortalContext): StaffImportPortal | null {
  if (!isTenantAuthority(context.authority)) return null;
  const fixture = registeredFixture(readTenantAuthority(context.authority).tenantId);
  return fixture && staffImportPortal(context, fixture);
}
