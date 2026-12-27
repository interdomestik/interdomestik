// Restore drill on disposable containers (DIRECTION.md, part 8, line 4). It builds a database from the
// journal, confirms invented payments with documents, loses the server, and restores a separate one
// from the base backup and the shipped log. It measures the recovery point and the recovery time.
//   node scripts/release-readiness/restore-drill/run.mjs --scenario lost-server --output <file>
// The output is a name inside tmp/readiness of this checkout. Start it with node itself: the tsx command
// kills a run that does not answer a signal at once, and then nobody removes the containers.
// The default times put the loss late in a shipping interval, near the worst case and not after a fresh one.
// It proves the procedure and the application's data. It does not prove a provider's backup.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { openGuardedClient } from '../../e2e-runtime-role.mjs';
import { recordPath, writeRecord } from '../record-files.mjs';
import { clearDrill, clearOnce, createDrillCluster, installed } from './cluster.mjs';
import {
  confirmAll,
  confirmPayment,
  createLedger,
  createTenantLogin,
  operatorError,
  readLedger,
  tableDigests,
  tenantAccess,
  untilReady,
} from './database.mjs';
import { createDocumentStore, createEscrow } from './documents.mjs';
import {
  compareDocuments,
  comparePayments,
  compareTables,
  differingPayments,
  judgeDrill,
  OBJECTIVES,
} from './measure.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCENARIOS = ['lost-server', 'operator-error'];
const PNPM = installed(
  path.join(path.dirname(process.execPath), 'pnpm'),
  '/opt/homebrew/bin/pnpm',
  '/usr/local/bin/pnpm',
  '/usr/bin/pnpm'
);
const { values: options } = parseArgs({
  options: {
    scenario: { type: 'string', default: 'lost-server' },
    output: { type: 'string' },
    'write-seconds': { type: 'string', default: '47' },
    'archive-seconds': { type: 'string', default: '10' },
  },
});
const writeSeconds = Number(options['write-seconds']);
const archiveSeconds = Number(options['archive-seconds']);
if (
  !SCENARIOS.includes(options.scenario) ||
  ![writeSeconds, archiveSeconds].every(value => Number.isInteger(value) && value > 0)
) {
  throw new Error('Usage: run.mjs [--scenario lost-server|operator-error] [--output <file>]');
}

// A wrong place for the record is refused before anything is created.
if (options.output) recordPath(options.output);

const runId = randomBytes(4).toString('hex');
const work = mkdtempSync(path.join(tmpdir(), `restore-drill-${runId}-`));
const cluster = createDrillCluster(runId, randomBytes(24).toString('hex'));
const documents = createDocumentStore(work);
const escrow = createEscrow(work);
const clear = clearOnce(() => clearDrill(cluster, work));
/** One guarded connection for the task; it is closed also when the task fails. */
async function using(url, task) {
  const client = await openGuardedClient(url, 'restore_drill');
  try {
    return await task(client);
  } finally {
    await client.end({ timeout: 5 });
  }
}
const step = text => console.log(`[restore-drill] ${text}`);

function build(url) {
  const env = {
    ...process.env,
    CI: '1',
    DATABASE_URL: url,
    DATABASE_URL_RLS: url,
    E2E_DATABASE_URL: url,
    E2E_DATABASE_URL_RLS: url,
  };
  for (const command of ['db:migrate', 'seed:e2e']) {
    execFileSync(PNPM, [command], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'inherit'] });
  }
}

function invent(index) {
  const reference = `DRILL-${runId}-${String(index).padStart(5, '0')}`;
  const documentKey = `${reference}.bin`;
  return {
    reference,
    amountMinor: 100 + index,
    documentKey,
    documentSha256: documents.store(documentKey),
  };
}

/** Confirms payments one by one; the witness holds only what the database acknowledged. */
async function confirmPayments(client) {
  const witness = [];
  const end = Date.now() + writeSeconds * 1000;
  let copied = false;
  async function confirmNext() {
    if (Date.now() < end) {
      const payment = invent(witness.length + 1);
      await confirmPayment(client, payment);
      witness.push({ ...payment, acknowledgedAt: Date.now() });
      if (!copied && Date.now() > end - writeSeconds * 500) {
        documents.copy();
        copied = true;
      }
      await pause(200);
      await confirmNext();
    }
  }
  await confirmNext();
  return witness;
}

async function drill() {
  const primary = cluster.startPrimary(archiveSeconds);
  await untilReady(task => using(primary, task));
  step('build the database from the journal and the synthetic seed');
  build(primary);
  const runtime = await createTenantLogin(primary);
  await using(primary, createLedger);
  const before = await using(primary, tableDigests);
  cluster.baseBackup();
  step(`base backup done; confirm payments for ${writeSeconds} s`);
  const witness = await using(primary, confirmPayments);
  const lostFrom = Date.now();
  const targetTime =
    options.scenario === 'operator-error' ? await using(primary, operatorError) : undefined;
  if (!targetTime) cluster.losePrimary();
  documents.lose();
  const incidentAt = Date.now();
  step(`incident (${options.scenario}); restore into a separate server`);

  const restored = cluster.startRestored(targetTime);
  await untilReady(task => using(restored, task));
  const databaseAt = Date.now();
  const copied = documents.restore();
  const configuration = escrow.restore();
  const restoredRuntime = new URL(runtime);
  restoredRuntime.port = new URL(restored).port;
  const access = await using(restoredRuntime.href, client => tenantAccess(client, 'tenant_mk'));
  const recovered = await using(restored, readLedger);
  const payments = comparePayments(witness, recovered, lostFrom);
  const lost = witness.filter(payment => payments.lost.includes(payment.reference));
  const replay = await using(restored, async client => {
    const first = await confirmAll(client, lost);
    const usableAt = Date.now();
    const second = await confirmAll(client, witness);
    const different = differingPayments(witness, await readLedger(client));
    return { first, second, different, usableAt };
  });
  const after = await using(restored, tableDigests);
  const { usableAt, ...replayed } = replay;
  return {
    payments,
    tables: compareTables(before, after),
    documents: compareDocuments(witness, copied, lostFrom),
    replay: replayed,
    configuration,
    access,
    databaseSeconds: (databaseAt - incidentAt) / 1000,
    recoverySeconds: (usableAt - incidentAt) / 1000,
    incidentAt: new Date(incidentAt).toISOString(),
    recoveryTarget: targetTime ?? 'the newest shipped log',
  };
}

/** The record of a drill that ran to its end; true when every line of it holds. */
function report(result) {
  const verdict = judgeDrill(result);
  const head = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  const record = {
    kind: 'restore-drill',
    version: 1,
    head: head.trim(),
    scenario: options.scenario,
    scope: 'disposable containers with synthetic data; no provider backup was tested',
    archiveSeconds,
    objectives: OBJECTIVES,
    ...result,
    ...verdict,
  };
  const text = `${JSON.stringify(record, null, 2)}\n`;
  if (options.output) writeRecord(options.output, text, { flag: 'wx' });
  console.log(text);
  return verdict.passed;
}

let passed = false;
const errors = [];
const outcome = await drill().catch(error => {
  errors.push(error);
});
// Before the record is written, so that the record says what the cleanup left behind.
const left = clear();
errors.push(...left);
try {
  if (outcome) passed = report({ ...outcome, cleanup: left.map(error => error.message) });
} catch (error) {
  errors.push(error);
}
for (const error of errors) console.error(error);
if (errors.length > 0) passed = false;
console.log(passed ? 'RESTORE-DRILL PASSED' : 'RESTORE-DRILL FAILED');
process.exitCode = passed ? 0 : 1;
