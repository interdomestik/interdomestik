import { childProof } from '../../../scripts/ci/pool-proof/supervisor.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import test from 'node:test';
import type postgres from 'postgres';
import { withDisposableClient } from '../src/disposable-client';
import { scratchServerMissing } from './pg/scratch-database';
import { credential, runtime, withMigrationOwner } from './runtime-grants-fixture';
import {
  type CommandCase,
  type RacePhase,
  seedVehicleCommandCases,
  vehicleChildCwd,
  vehicleChildEnv,
  vehicleChildModule,
} from './vehicle-transition-evidence-command.fixture';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// The child process runs the real restricted-login commands; this parent changes the reviewed
// document through the migration owner and decides which commit comes first.
function startChild(runtimeUrl: string, cases: unknown, phase: RacePhase) {
  const proof = childProof(vehicleChildModule(), phase, vehicleChildEnv(runtimeUrl, cases, phase));
  const child = spawn(process.execPath, [...proof.args, '--import', 'tsx', vehicleChildModule()], {
    cwd: vehicleChildCwd(),
    env: proof.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const waiters = new Map<string, () => void>();
  const seen: string[] = [];
  let stderr = '';
  child.stderr.on('data', chunk => {
    stderr += String(chunk);
    const hit =
      /pool-proof: (?:missing proof envelope|aliased pools|queryClient(?:Admin|Rls) observed max [0-9]+, expected [0-9]+|disposable target refused)/u.exec(
        stderr
      );
    if (hit) console.error(hit[0]);
  });
  createInterface({ input: child.stdout }).on('line', line => {
    seen.push(line);
    for (const [prefix, wake] of waiters) if (line.startsWith(prefix)) wake();
  });
  const exit = new Promise<number | null>(resolve => child.on('close', code => resolve(code)));
  return {
    send: (line: string) => child.stdin.write(`${line}\n`),
    kill: () => child.kill('SIGKILL'),
    line: (prefix: string, ms = 30_000) =>
      new Promise<string>((resolve, reject) => {
        const found = () => seen.find(line => line.startsWith(prefix));
        if (found()) {
          proof.accept(child.pid);
          return resolve(found()!);
        }
        const timer = setTimeout(
          () => reject(new Error(`child never printed ${prefix}\n${seen.join('\n')}\n${stderr}`)),
          ms
        );
        void exit.then(() => {
          if (!waiters.delete(prefix)) return;
          clearTimeout(timer);
          try {
            proof.accept(child.pid);
            reject(new Error('attested vehicle child exited before ' + prefix));
          } catch (error) {
            reject(error);
          }
        });
        waiters.set(prefix, () => {
          clearTimeout(timer);
          waiters.delete(prefix);
          try {
            proof.accept(child.pid);
            resolve(found()!);
          } catch (error) {
            reject(error);
          }
        });
      }),
    dump: () => `${seen.join('\n')}\n${stderr}`,
    finish: async () => {
      const code = await exit;
      proof.accept(child.pid);
      assert.equal(code, 0, `${seen.join('\n')}\n${stderr}`);
      const result = seen.find(line => line.startsWith('VEHICLE_COMMAND_RESULT '));
      assert.ok(result, 'child returns its proof receipt');
      return JSON.parse(result.slice('VEHICLE_COMMAND_RESULT '.length));
    },
  };
}

async function waitBlocked(admin: postgres.Sql, predicate: 'writer' | 'transition') {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const rows =
      predicate === 'writer'
        ? await admin`select 1 from pg_stat_activity where wait_event_type = 'Lock'
            and query ilike 'update claim_documents%'`
        : await admin`select 1 from pg_stat_activity where wait_event_type = 'Lock'
            and usename = ${runtime}`;
    if (rows.length > 0) return;
    await sleep(100);
  }
  assert.fail(`no ${predicate} ever waited for a lock`);
}

const claimState = async (admin: postgres.Sql, fixture: CommandCase) => {
  const [row] = await admin`select case_lifecycle_state as state, lifecycle_version as version
    from claim where id = ${fixture.claimId}`;
  return { ...row };
};
const evidenceStatuses = async (admin: postgres.Sql, fixture: CommandCase) =>
  (
    await admin`select evidence_status as status from claim_transition_evidence
      where claim_id = ${fixture.claimId} order by evidence_type`
  ).map(row => row.status);

test(
  'a document changed while a vehicle transition commits is serialized with it in both commit orders',
  { timeout: 120_000 },
  async t => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return t.skip(missing);
    await withMigrationOwner('late', async (_owner, admin, url, password) => {
      const cases = await seedVehicleCommandCases(admin);
      const runtimeUrl = credential(url, runtime, password);
      // `admin` holds one connection: the blocked writers use their own, so it stays free to watch.
      const writerUrl = new URL(process.env.DATABASE_URL!);
      writerUrl.pathname = url.pathname;
      await withDisposableClient(
        writerUrl.toString(),
        { applicationName: 'vehicle_race_writer', max: 2 },
        async writer => {
          await t.test(
            'transition first: the document change waits for the commit and then revokes the proof',
            async () => {
              const fixture = cases.raceFirst;
              const child = startChild(runtimeUrl, cases, 'race-first');
              t.after(() => child.kill());
              const held = await child.line('RACE_HELD ');
              assert.deepEqual(JSON.parse(held.slice('RACE_HELD '.length)), {
                success: true,
                fromStatus: 'evaluation',
                lifecycleVersion: 1,
                status: 'negotiation',
              });
              t.diagnostic(child.dump());
              let settled = false;
              const change = writer`update claim_documents set file_size = file_size + 1
            where id = ${fixture.documentId}`.then(() => (settled = true));
              // The source document stays locked until the transition commits.
              await waitBlocked(admin, 'writer');
              await sleep(300);
              assert.equal(settled, false, 'the change must not commit under the open transition');
              assert.deepEqual(await evidenceStatuses(admin, fixture), ['signed', 'reviewed']);
              child.send('COMMIT');
              await change;
              const receipt = await child.finish();
              assert.deepEqual(receipt.outcome, {
                success: true,
                fromStatus: 'evaluation',
                lifecycleVersion: 1,
                status: 'negotiation',
              });
              assert.deepEqual(await claimState(admin, fixture), { state: 'recovery', version: 1 });
              assert.deepEqual(await evidenceStatuses(admin, fixture), ['revoked', 'revoked']);
            }
          );

          await t.test(
            'document change first: the transition waits, sees the change and is refused',
            async () => {
              const fixture = cases.raceSecond;
              const child = startChild(runtimeUrl, cases, 'race-second');
              t.after(() => child.kill());
              await child.line('RACE_READY');
              let release!: () => void;
              const gate = new Promise<void>(resolve => (release = resolve));
              let updated!: () => void;
              const updatedPromise = new Promise<void>(resolve => (updated = resolve));
              const blocker = writer.begin(async tx => {
                await tx`update claim_documents set file_size = file_size + 1
              where id = ${fixture.documentId}`;
                updated();
                await gate;
              });
              await updatedPromise;
              child.send('GO');
              // The transition must queue behind the uncommitted change instead of reading the old row.
              await waitBlocked(admin, 'transition');
              await sleep(300);
              assert.equal(
                (await claimState(admin, fixture)).state,
                'evaluation',
                'the transition has not committed while the change is open'
              );
              release();
              await blocker;
              const receipt = await child.finish();
              assert.deepEqual(receipt.outcome, { success: false, error: 'transition_rejected' });
              assert.deepEqual(await claimState(admin, fixture), {
                state: 'evaluation',
                version: 0,
              });
              assert.deepEqual(await evidenceStatuses(admin, fixture), ['revoked', 'revoked']);
            }
          );
        }
      );
    });
  }
);
