import { isTenantAuthority, readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { executeImport, openScope } from './commands.server';
import { completePopulation } from './fixture-population.server';
import { fixtureEvidence, registeredFixture, type ImportFixture } from './fixture.server';
import {
  issueFreshness,
  issueIntent,
  readIntent,
  requireFreshness,
  shownGroups,
} from './proof.server';
import { recovery } from './recovery.server';
import {
  Refusal,
  requireFact,
  type PortalCheck,
  type PortalGroup,
  type Scope,
} from './protocol.server';
import {
  listSchema,
  outcomeSchema,
  parse,
  previewSchema,
  recorded,
  settled,
  submitSchema,
  type PortalContext,
  type RecordedImport,
  type Retained,
  type StaffImportPreview,
} from './staff-contract.server';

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
    // The digests are known once a check has read the sheet; the file alone needs no reading.
    const digests: string[] = [];
    const answers = recovery(
      async () => {
        const { readRecorded } = await reads();
        const found = await readRecorded(s, fixture, request, intent);
        return found && recorded(found);
      },
      async () => (await reads()).uploadRecorded(s, request.file, digests)
    );
    return { s, request, intent, digests, ...answers };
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
    // Recorded, and not this actor's to see: a new key cannot use the content.
    requireFact(result.status === 'eligible');
    return eligible(s, request.key, issueIntent(s, session, request, result.shown), result);
  }

  /**
   * After a committed attempt without a visible receipt. Only a record under another key proves an
   * earlier upload; a receipt that is hidden or missing leaves the outcome unknown.
   */
  async function earlierUpload(s: Scope, q: Retained, request: { key: string; file: string }) {
    const again = await evaluate(s, q, request).catch(() => null);
    requireFact(again?.status === 'existing_upload', 'unknown');
    return recorded(again.lists, 'existing_upload');
  }

  async function renew(q: Retained): Promise<StaffImportPreview> {
    const { s, request, intent, digests, exact, settled: own, refused } = await retainedRequest(q);
    const found = await exact();
    if (found) return found;
    try {
      const result = await evaluate(s, q, request);
      // Another key recorded this content: the current state, as preview and submit answer it.
      if (result.status === 'existing_upload') return recorded(result.lists, 'existing_upload');
      requireFact(result.status !== 'recorded', 'unknown');
      // The sheet may have expired after an attempt committed it. Only an unrecorded one is refused.
      if (result.status === 'format') return (await own()) ?? result;
      digests.push(...result.shown.map(group => group.digest));
      requireFact(intent.binds(result.shown));
      return eligible(s, q.key, intent.token, result);
    } catch (error) {
      return refused(error);
    }
  }

  async function submit(q: z.output<typeof submitSchema>): Promise<RecordedImport> {
    const { s, request, intent, digests, exact, refused } = await retainedRequest(q);
    const found = await exact();
    if (found) return found;

    let predecessors: (string | null)[];
    try {
      const result = await evaluate(s, q, request);
      requireFact(result.status !== 'format', 'invalid');
      if (result.status === 'existing_upload') return recorded(result.lists, 'existing_upload');
      // Recorded without a receipt this actor may see: this attempt, an earlier one or a peer's.
      requireFact(result.status !== 'recorded', 'unknown');
      digests.push(...result.shown.map(group => group.digest));
      requireFact(intent.binds(result.shown));
      requireFreshness(s, intent.token, result.shown, q.proof, result.at);
      predecessors = result.shown.map(group => group.previous);
    } catch (error) {
      return refused(error);
    }

    const { portal, refusal: checked } = check(s, q.predecessor, (current, groups) => {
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
      // S2a may answer from an earlier upload of the same content. Only the exact key is `recorded`,
      // and after a commit no refused read may hide that something was recorded.
      const own = await exact().catch(() => null);
      return own ?? earlierUpload(s, q, request);
    }
    // Without a refusal of its own, an unavailable answer after dispatch leaves the write unknown.
    const code = result.code === 'import_unavailable' && !checked() ? 'unknown' : result.code;
    return refused(new Refusal(code));
  }

  return {
    list: (input: unknown) =>
      settled(async () => {
        const { page } = parse(listSchema, input);
        const s = await open({ entity: fixture.entities[0].id });
        const { readStaffImports } = await import('./staff-lists.server');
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
        return (await exact()) ?? { status: 'unknown' };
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
