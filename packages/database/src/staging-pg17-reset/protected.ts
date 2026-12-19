import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { refuse, ResetFault, seal } from './contract';
import { readMarker, readPostState } from './readback';
import {
  acknowledgeResetCommit,
  assignResetXid,
  boundResetTransaction,
  requireProtectedSession,
  requireResetIsolation,
} from './session';
import {
  copyProtectedInput,
  requireProtectedInput,
  resetInTransaction,
  type ProtectedReset,
} from './transaction';

export type Registration = Awaited<ReturnType<typeof requireProtectedSession>> & { xid8: string };

type Controller = {
  register: (backend: Registration) => Promise<void>;
  preState: (digest: string) => Promise<void>;
  committing: (postStateSha256: string) => Promise<void>;
  outcome: (state: ResetOutcome) => Promise<void>;
};

export type ResetOutcome =
  'COMMITTED_UNVERIFIED_HOLD' | 'ROLLED_BACK_UNVERIFIED_HOLD' | 'OUTCOME_UNKNOWN';

async function rollback(sql: Session) {
  try {
    return (await sql`ROLLBACK`).command === 'ROLLBACK';
  } catch {
    return false;
  }
}

/** The caller owns the single-use lease and reserved TLS socket. It always revokes and drains it. */
export async function runProtectedReset(sql: Session, input: ProtectedReset, control: Controller) {
  const request = copyProtectedInput(input);
  let began = false;
  let commitSent = false;
  let outcome: ResetOutcome = 'OUTCOME_UNKNOWN';
  let code: string | undefined;
  try {
    requireProtectedInput(request);
    const backend = await requireProtectedSession(sql, request.target, 'executor');
    began = true;
    if ((await sql`BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE`).command !== 'BEGIN')
      refuse('SESSION_REFUSED');
    await boundResetTransaction(sql);
    await control.register({ ...backend, xid8: await assignResetXid(sql) });
    const checkSession = () => requireProtectedSession(sql, request.target, 'executor', backend);
    await resetInTransaction(sql, request, request, checkSession, undefined, async digest => {
      await readMarker(sql, request);
      await control.preState(digest);
    });
    const postState = await readPostState(sql, request, 'executor');
    await checkSession();
    await requireResetIsolation(sql);
    await control.committing(seal(postState));
    await checkSession();
    await requireResetIsolation(sql);
    requireProtectedInput(request);
    commitSent = true;
    await acknowledgeResetCommit(() => sql`COMMIT`);
    outcome = 'COMMITTED_UNVERIFIED_HOLD';
  } catch (error) {
    code = error instanceof ResetFault ? error.message : 'A1_RESET_EXECUTION_FAILED';
    if (!commitSent && began && (await rollback(sql))) outcome = 'ROLLED_BACK_UNVERIFIED_HOLD';
  }
  try {
    await control.outcome(outcome);
  } catch {
    return { state: 'OUTCOME_UNKNOWN', code: 'A1_RESET_OUTCOME_UNACKNOWLEDGED' } as const;
  }
  return { state: outcome, code };
}
