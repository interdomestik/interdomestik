import { withDisposableClient } from '../disposable-client';
import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { requireEmptyPlatformData } from '../staging-pg17-fresh-catalog';
import {
  replayPg17FreshJournal,
  validatePg17FreshJournal,
  type Pg17FreshJournal,
} from '../staging-pg17-fresh-release';
import { readRoutineAuthority, requireFreshCapabilityRole } from './authority';
import { readResetCatalog, requireReplayedSchemaGrant } from './catalog';
import {
  checkAbort,
  ResetFault,
  refuse,
  seal,
  type ResetApproval,
  type ResetBinding,
  type ResetPhase,
} from './contract';
import { dropResetObjects } from './drop';
import { readResetEvidence, requireApprovedEvidence } from './evidence';
import { lockResetTables, readResetTables, type Table } from './inventory';
import {
  acknowledgeResetCommit,
  boundResetTransaction,
  requireResetBinding,
  requireResetIsolation,
  requireScratchSession,
  requireScratchUrl,
} from './session';

type ResetRequest = Readonly<{
  url: string;
  binding: ResetBinding;
  journal: Pg17FreshJournal;
  provenanceKey: Uint8Array;
  signal: AbortSignal;
}>;

type Observer = (phase: ResetPhase) => void | Promise<void>;

function platform(tables: readonly Table[]) {
  return seal(tables.filter(table => table.schema === 'auth' || table.schema === 'storage'));
}

async function resetInTransaction(
  sql: Session,
  request: ResetRequest,
  approved: ResetApproval,
  database: string,
  pid: number,
  observe?: Observer
) {
  await boundResetTransaction(sql);
  const tables = await lockResetTables(sql, approved.evidence.tables);
  if (tables.filter(table => table.schema === 'public').length !== 125) refuse('CATALOG_DRIFT');
  await requireScratchSession(sql, { ...approved, database }, pid);
  await requireResetIsolation(sql);
  const { journal, provenanceKey, signal } = request;
  const before = await readResetEvidence(sql, tables, journal, approved.ledgerCount, provenanceKey);
  requireApprovedEvidence(before.evidence, approved.evidence);
  await requireEmptyPlatformData(sql, true);
  await requireFreshCapabilityRole(sql, false);
  await requireResetIsolation(sql);
  checkAbort(signal);

  await dropResetObjects(
    sql,
    before.roots,
    before.closure,
    before.runtimeOid,
    before.routineAuthority
  );
  if ((await readResetCatalog(sql, false)) !== before.evidence.preserved)
    refuse('PRESERVATION_DRIFT');
  await observe?.('dropped');
  checkAbort(signal);
  const proof = await replayPg17FreshJournal(sql, journal, signal, true, async count => {
    if (count === 1) await observe?.('replaying');
  });
  await requireFreshCapabilityRole(sql, true);
  await requireReplayedSchemaGrant(sql);
  if ((await readRoutineAuthority(sql)) !== before.routineAuthority) refuse('AUTHORITY_REFUSED');
  if ((await readResetCatalog(sql, false)) !== before.evidence.preserved)
    refuse('PRESERVATION_DRIFT');

  const rebuilt = await readResetTables(sql);
  if (platform(rebuilt) !== platform(tables)) refuse('PRESERVATION_DRIFT');
  await observe?.('verified');
  if (seal(await readResetTables(sql)) !== seal(rebuilt)) refuse('CATALOG_DRIFT');
  await requireScratchSession(sql, { ...approved, database }, pid);
  await requireResetIsolation(sql);
  checkAbort(signal);
  return { ...proof, journalCount: journal.entries.length, journalSha256: journal.journalSha256 };
}

async function runReset(
  sql: Session,
  request: ResetRequest,
  approved: ResetApproval,
  database: string,
  observe?: Observer
) {
  const pid = await requireScratchSession(sql, { ...approved, database });
  await sql`BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE`;
  let proof;
  try {
    proof = await resetInTransaction(sql, request, approved, database, pid, observe);
  } catch (error) {
    const receipt = await sql`ROLLBACK`.catch(() => refuse('CLEANUP_FAILED'));
    if (receipt.command !== 'ROLLBACK') refuse('CLEANUP_FAILED');
    throw error;
  }
  await acknowledgeResetCommit(() => sql`COMMIT`);
  return { status: 'RESET_COMMITTED' as const, ...proof };
}

/** Internal disposable-lane entry point. The observer receives phase codes only. */
export async function runDisposablePg17Reset(
  input: ResetRequest,
  approval: ResetApproval,
  observe?: Observer
) {
  try {
    const request = {
      ...input,
      binding: { ...input.binding },
      journal: structuredClone(input.journal),
      provenanceKey: Uint8Array.from(input.provenanceKey),
    };
    const approved = structuredClone(approval);
    checkAbort(request.signal);
    requireResetBinding(request.binding, approved.binding);
    const database = requireScratchUrl(request.url, approved.marker);
    validatePg17FreshJournal(request.journal);
    if (
      !Number.isInteger(approved.ledgerCount) ||
      approved.ledgerCount < 115 ||
      approved.ledgerCount > request.journal.entries.length
    )
      refuse('LEDGER_DRIFT');

    let committed: Awaited<ReturnType<typeof runReset>> | undefined;
    await withDisposableClient(request.url, { applicationName: 'a1_pg17_reset' }, async client => {
      const session = await client.reserve();
      // Closing this single-use client also closes the reserved backend on ambiguous outcomes.
      try {
        committed = await runReset(session, request, approved, database, observe);
      } finally {
        session.release();
      }
    }).catch(error => {
      if (committed) refuse('COMMIT_UNCERTAIN');
      throw error;
    });
    if (!committed) refuse('EXECUTION_FAILED');
    return committed;
  } catch (error) {
    if (error instanceof ResetFault) throw error;
    if (input.signal.aborted) refuse('ABORTED');
    if (error instanceof Error && error.message === 'STAGING_PG17_JOURNAL_REFUSED')
      refuse('LEDGER_DRIFT');
    refuse('EXECUTION_FAILED');
  }
}
