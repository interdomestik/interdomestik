import type { MigrationExecutionSql } from './migration-execution-contracts';
import { sha256, type JournalEntry, type readReleaseJournal } from './release-migration-journal';
import { inspectReleaseRuntimeAcl } from './release-runtime-acl';
import {
  runtimeGrantsMigrationTags,
  unregisteredRuntimeGrantsBoundary,
} from './release-runtime-grants-migrations';
import { sponsorRuntimeRole } from './release-sponsor-checkpoint';
import {
  inspectTarget,
  runSequentially,
  type ApplySponsorRange,
  type Target,
} from './release-sponsor-sequence';

export type RuntimeGrantsPins = Record<string, { baseline: string; final: string }>;

type RuntimeGrantsEvidence = {
  type: 'runtime-grants-baseline' | 'runtime-grants-final';
  tag: string;
  evidence: { target: Target; acl: Awaited<ReturnType<typeof inspectReleaseRuntimeAcl>> };
};

export type RuntimeGrantsExpandOptions = {
  pins?: RuntimeGrantsPins;
  record: (transactionId: string, event: RuntimeGrantsEvidence) => void | Promise<void>;
};

export function pendingRuntimeGrantsBoundaries(
  journal: Pick<ReturnType<typeof readReleaseJournal>, 'entries' | 'migrations'>,
  { beforeCount, expandCount }: { beforeCount: number; expandCount: number },
  registry = runtimeGrantsMigrationTags
) {
  return journal.entries.slice(beforeCount, expandCount).filter(entry => {
    if (registry.includes(entry.tag)) return true;
    // Match the routine identifier even in quoted PL/pgSQL and dynamic SQL bodies.
    if (
      journal.migrations[entry.idx].sql.some(statement =>
        /\binterdomestik_apply_runtime_grants\b/iu.test(statement)
      )
    )
      throw new Error(unregisteredRuntimeGrantsBoundary);
    return false;
  });
}

export async function expandWithRuntimeGrants(
  sql: MigrationExecutionSql,
  journal: ReturnType<typeof readReleaseJournal>,
  boundaries: JournalEntry[],
  through: number,
  scratch: boolean,
  options: RuntimeGrantsExpandOptions | undefined,
  apply: ApplySponsorRange
): Promise<void> {
  const first = boundaries[0].idx;
  if (scratch) {
    const [role] = await sql`SELECT 1 FROM pg_roles WHERE rolname = ${sponsorRuntimeRole}`;
    if (!role) {
      await apply(first, through);
      return;
    }
  }
  if (
    !options ||
    boundaries.some(({ tag }) => !options.pins?.[tag]?.baseline || !options.pins[tag].final)
  ) {
    throw new Error('RUNTIME_GRANTS_ACL_PIN_MISMATCH');
  }

  const [{ database, transactionId }] = await sql<{ database: string; transactionId: string }[]>`
    select current_database() as database, pg_current_xact_id()::text as "transactionId"
  `;
  const entries = journal.migrations.map((migration, idx) => ({
    ...migration,
    tag: journal.entries[idx].tag,
  }));

  const attest = async (tag: string, phase: 'baseline' | 'final') => {
    const target = await inspectTarget(sql, database, entries);
    const acl = await inspectReleaseRuntimeAcl(sql);
    if (sha256(JSON.stringify({ posture: target.posture, acl })) !== options.pins?.[tag]?.[phase])
      throw new Error('RUNTIME_GRANTS_ACL_PIN_MISMATCH');
    await options.record(transactionId, {
      type: `runtime-grants-${phase}`,
      tag,
      evidence: { target, acl },
    });
  };

  let current = first;
  await runSequentially(boundaries, async ({ idx, tag }) => {
    if (idx > current) await apply(current, idx);
    await attest(tag, 'baseline');
    await apply(idx, idx + 1);
    await attest(tag, 'final');
    current = idx + 1;
  });
  if (through > current) await apply(current, through);
}
