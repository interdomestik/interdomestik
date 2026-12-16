import { withDisposableClient } from '../disposable-client';
import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { validatePg17FreshJournal } from '../staging-pg17-fresh-release';
import {
  checkAbort,
  ResetFault,
  refuse,
  type ResetApproval,
  type ResetBinding,
  type ResetPhase,
} from './contract';
import { resetInTransaction, type ResetInput } from './transaction';
import {
  boundResetTransaction,
  requireResetBinding,
  requireScratchSession,
  requireScratchUrl,
  withResetCommitOutcome,
} from './session';

type ResetRequest = ResetInput &
  Readonly<{
    url: string;
    binding: ResetBinding;
  }>;

type Observer = (phase: ResetPhase) => void | Promise<void>;

async function prepareResetCommit(
  sql: Session,
  request: ResetRequest,
  approved: ResetApproval,
  database: string,
  observe?: Observer
) {
  const pid = await requireScratchSession(sql, { ...approved, database });
  await sql`BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE`;
  try {
    await boundResetTransaction(sql);
    return await resetInTransaction(
      sql,
      request,
      approved,
      () => requireScratchSession(sql, { ...approved, database }, pid),
      observe
    );
  } catch (error) {
    const receipt = await sql`ROLLBACK`.catch(() => refuse('CLEANUP_FAILED'));
    if (receipt.command !== 'ROLLBACK') refuse('CLEANUP_FAILED');
    throw error;
  }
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

    return await withResetCommitOutcome(commit =>
      withDisposableClient(request.url, { applicationName: 'a1_pg17_reset' }, async client => {
        const session = await client.reserve();
        // Closing this single-use client also closes the reserved backend on ambiguous outcomes.
        try {
          const proof = await prepareResetCommit(session, request, approved, database, observe);
          await commit(() => session`COMMIT`);
          return { status: 'RESET_COMMITTED' as const, ...proof };
        } finally {
          session.release();
        }
      })
    );
  } catch (error) {
    if (error instanceof ResetFault) throw error;
    if (input.signal.aborted) refuse('ABORTED');
    if (error instanceof Error && error.message === 'STAGING_PG17_JOURNAL_REFUSED')
      refuse('LEDGER_DRIFT');
    refuse('EXECUTION_FAILED');
  }
}
