import { resolveLedgerOwner } from '../migration-ledger-catalog';
import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { sha256 } from '../release-migration-journal';
import { verifyPg17FreshJournal } from '../staging-pg17-fresh-release';
import { readRoutineAuthority, requireFreshCapabilityRole } from './authority';
import { readResetCatalog, requireReplayedSchemaGrant } from './catalog';
import { refuse, seal } from './contract';
import {
  readApplicationSequences,
  readLedgerSeal,
  readResetEvidence,
  requireApprovedEvidence,
} from './evidence';
import { readResetTables } from './inventory';
import { copyProtectedInput, requireProtectedInput, type ProtectedReset } from './transaction';
import { readResetProvenance } from './provenance';
import { requireProtectedSession, requireResetIsolation } from './session';

export async function readMarker(sql: Session, input: ProtectedReset) {
  const [state] = await sql<{ present: boolean }[]>`
    SELECT pg_catalog.to_regnamespace('runtime_attestation') IS NOT NULL AS present`;
  if (state?.present !== (input.markerState === 'preserved')) refuse('PRESERVATION_DRIFT');
  if (!state.present) return null;
  const rows = await sql<{ marker: string }[]>`
    SELECT marker FROM runtime_attestation.backend_marker LIMIT 2`;
  if (rows.length !== 1 || sha256(rows[0].marker) !== input.markerSha256)
    refuse('PRESERVATION_DRIFT');
  return input.markerSha256;
}

async function readGrantDefinition(sql: Session, executorOid: string) {
  const [row] = await sql<{ body: string }[]>`
    SELECT pg_catalog.pg_get_functiondef(p.oid) AS body FROM pg_catalog.pg_proc p
    WHERE p.oid = pg_catalog.to_regprocedure('public.interdomestik_apply_runtime_grants(name)')
      AND p.proowner::text = ${executorOid} AND p.prokind = 'f' AND NOT p.prosecdef
      AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']`;
  if (!row) refuse('AUTHORITY_REFUSED');
  return sha256(row.body);
}

export async function readPostState(
  sql: Session,
  input: ProtectedReset,
  mode: 'executor' | 'reader'
) {
  const owner = mode === 'reader' ? input.target.executor : undefined;
  const baseline = await verifyPg17FreshJournal(sql, input.journal, true, owner);
  await sql`SET LOCAL search_path = pg_catalog`;
  await requireFreshCapabilityRole(sql, true, owner);
  await requireReplayedSchemaGrant(sql);
  const grant = await readGrantDefinition(sql, input.target.executor.oid);
  if (grant !== input.grantDefinitionSha256) refuse('AUTHORITY_REFUSED');
  const marker = await readMarker(sql, input);
  const preserved = await readResetCatalog(sql, false, true, owner);
  if (preserved !== input.evidence.preserved) refuse('PRESERVATION_DRIFT');
  const tables = await readResetTables(sql);
  const data = await readResetProvenance(
    sql,
    tables.filter(t => t.schema !== 'drizzle'),
    input.provenanceKey
  );
  return {
    baseline,
    tables: seal(tables),
    catalog: await readResetCatalog(sql, true),
    authority: await readRoutineAuthority(sql, owner),
    preserved,
    data: seal([data.seal, await readApplicationSequences(sql)]),
    ledger: await readLedgerSeal(sql, input.journal, input.journal.entries.length, owner),
    grant,
    marker,
  };
}

export type ReadbackBasis = Readonly<{
  xid8: string | null;
  postStateSha256: string | null;
  durableOutcome: 'committed' | 'aborted' | null;
}>;

/** Called only after the control authority retires execution and proves provider revocation and exit. */
export async function readProtectedReset(
  sql: Session,
  input: ProtectedReset,
  basis: ReadbackBasis
) {
  const request = copyProtectedInput(input);
  const { xid8, postStateSha256, durableOutcome } = basis;
  requireProtectedInput(request);
  try {
    await sql`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`;
    await boundReader(sql);
    const reader = await requireProtectedSession(sql, request.target, 'reader');
    await requireResetIsolation(sql);
    const owner = request.target.executor;
    await resolveLedgerOwner(sql, owner);
    const [transaction] =
      xid8 === null
        ? [{ status: 'aborted' }]
        : await sql<
            { status: string | null }[]
          >`SELECT pg_catalog.pg_xact_status(${xid8}::xid8) AS status`;
    const status = transaction?.status;
    if (durableOutcome !== null && status !== durableOutcome) refuse('COMMIT_UNCERTAIN');
    let observed: string;
    if (status === 'committed' && xid8 !== null) {
      observed = seal(await readPostState(sql, request, 'reader'));
      if (observed !== postStateSha256) refuse('PRESERVATION_DRIFT');
    } else if (status === 'aborted') {
      await readMarker(sql, request);
      const tables = await readResetTables(sql);
      const { evidence } = await readResetEvidence(
        sql,
        tables,
        request.journal,
        request.ledgerCount,
        request.provenanceKey,
        owner
      );
      requireApprovedEvidence(evidence, request.evidence);
      observed = seal(evidence);
    } else {
      refuse('COMMIT_UNCERTAIN');
    }
    await requireProtectedSession(sql, request.target, 'reader', reader);
    await requireResetIsolation(sql);
    requireProtectedInput(request);
    return {
      state: status === 'committed' ? 'COMMITTED_VERIFIED_HOLD' : 'ROLLED_BACK_VERIFIED_HOLD',
      xid8,
      resolution: xid8 === null ? 'pre-registration' : 'registered-xid',
      stateSha256: observed,
    } as const;
  } finally {
    const end = await sql`ROLLBACK`.catch(() => refuse('CLEANUP_FAILED'));
    if (end.command !== 'ROLLBACK') refuse('CLEANUP_FAILED');
  }
}

async function boundReader(sql: Session) {
  await sql`SET LOCAL search_path = pg_catalog`;
  await sql`SET LOCAL row_security = off`;
  await sql`SET LOCAL statement_timeout = '45s'`;
  await sql`SET LOCAL lock_timeout = '5s'`;
  await sql`SET LOCAL idle_in_transaction_session_timeout = '45s'`;
  await sql`SET LOCAL transaction_timeout = '180s'`;
}
