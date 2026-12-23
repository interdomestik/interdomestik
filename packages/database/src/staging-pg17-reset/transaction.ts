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
  executor,
  refuse,
  seal,
  type ResetApproval,
  type ResetEvidence,
  type ResetPhase,
} from './contract';
import { dropResetObjects } from './drop';
import { readResetEvidence, requireApprovedEvidence } from './evidence';
import { lockResetTables, readResetTables, type Table } from './inventory';
import { lockResetTransaction, requireResetIsolation, type ProtectedTarget } from './session';

export type ResetInput = Readonly<{
  journal: Pg17FreshJournal;
  provenanceKey: Uint8Array;
  signal: AbortSignal;
}>;
type Observer = (phase: ResetPhase) => void | Promise<void>;

function platform(tables: readonly Table[]) {
  return seal(tables.filter(table => table.schema === 'auth' || table.schema === 'storage'));
}

export async function resetInTransaction(
  sql: Session,
  request: ResetInput,
  approved: Pick<ResetApproval, 'ledgerCount' | 'evidence'>,
  checkSession: () => Promise<unknown>,
  observe?: Observer,
  recordPreState?: (digest: string) => Promise<void>
) {
  await lockResetTransaction(sql);
  const tables = await lockResetTables(sql, approved.evidence.tables);
  if (tables.filter(table => table.schema === 'public').length !== 125) refuse('CATALOG_DRIFT');
  await checkSession();
  await requireResetIsolation(sql);
  const { journal, provenanceKey, signal } = request;
  const before = await readResetEvidence(sql, tables, journal, approved.ledgerCount, provenanceKey);
  requireApprovedEvidence(before.evidence, approved.evidence);
  await requireEmptyPlatformData(sql, true);
  await requireFreshCapabilityRole(sql, false);
  await requireResetIsolation(sql);
  checkAbort(signal);

  if (recordPreState) {
    await recordPreState(seal(before.evidence));
    await requireResetIsolation(sql);
  }
  checkAbort(signal);
  await dropResetObjects(sql, before.closure, before.runtimeOid, before.routineAuthority);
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
  if ((await readResetCatalog(sql, false, true)) !== before.evidence.preserved)
    refuse('PRESERVATION_DRIFT');

  const rebuilt = await readResetTables(sql);
  if (platform(rebuilt) !== platform(tables)) refuse('PRESERVATION_DRIFT');
  await observe?.('verified');
  if (seal(await readResetTables(sql)) !== seal(rebuilt)) refuse('CATALOG_DRIFT');
  await checkSession();
  await requireResetIsolation(sql);
  checkAbort(signal);
  return { ...proof, journalCount: journal.entries.length, journalSha256: journal.journalSha256 };
}

export type ProtectedReset = ResetInput &
  Readonly<{
    target: ProtectedTarget;
    evidence: ResetEvidence;
    ledgerCount: number;
    deadline: number;
    markerState: 'absent' | 'preserved';
    markerSha256: string;
    grantDefinitionSha256: string;
  }>;

export function requireProtectedInput(input: ProtectedReset) {
  checkAbort(input.signal);
  if (!Number.isFinite(input.deadline) || input.deadline <= Date.now()) refuse('BINDING_REFUSED');
  const { target, evidence } = input;
  if (
    target.executor.name !== executor ||
    target.reader.name === target.executor.name ||
    target.reader.oid === target.executor.oid ||
    !Number.isInteger(target.timeline) ||
    target.timeline < 1 ||
    !Number.isInteger(input.ledgerCount) ||
    input.ledgerCount < 115 ||
    input.ledgerCount > input.journal.entries.length ||
    input.provenanceKey.byteLength !== 32 ||
    !['absent', 'preserved'].includes(input.markerState) ||
    ![...Object.values(evidence), input.grantDefinitionSha256, input.markerSha256].every(digest =>
      /^[0-9a-f]{64}$/u.test(digest)
    )
  )
    refuse('BINDING_REFUSED');
  validatePg17FreshJournal(input.journal);
}

export function copyProtectedInput(input: ProtectedReset): ProtectedReset {
  const { signal, ...sealed } = input;
  return { ...structuredClone(sealed), signal };
}
