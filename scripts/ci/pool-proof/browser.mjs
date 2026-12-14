import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { resolvePlaywrightNetwork } from '../../../apps/web/playwright-network.ts';
import { openDisposableClient } from '../../../packages/database/src/disposable-client.ts';
import { root, validate } from './observer.mjs';

const [journey, project, mode = 'candidate'] = process.argv.slice(2);
assert.ok(['cash', 'sponsor'].includes(journey) && ['candidate', 'negative'].includes(mode));
assert.ok(['gate-ks-sq', 'gate-mk-contract', 'gate-mk-mk'].includes(project));
assert.ok(journey === 'cash' || project === 'gate-ks-sq');
assert.ok(
  process.env.E2E_DATABASE_URL &&
    process.env.PW_EXTERNAL_SERVER !== '1' &&
    process.env.PW_REUSE_SERVER !== '1'
);
const {
  PORT: port,
  BIND_HOST: host,
  BASE_URL,
} = resolvePlaywrightNetwork({
  PW_PORT: process.env.PW_PORT ?? '3197',
});
const readiness = new URL('/robots.txt', BASE_URL);
await new Promise((ok, fail) => {
  const listener = createServer();
  listener.once('error', fail);
  listener.listen(port, host, () => listener.close(ok));
});
const admin = openDisposableClient(process.env.E2E_DATABASE_URL, {
  applicationName: 'f1_watchdog',
});
const dir = mkdtempSync(join(tmpdir(), 'f1-browser-'));
const run = randomUUID();
const web = join(root, 'apps/web');
const read = name => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const has = name => existsSync(join(dir, name));
const stop = pid => {
  if (pid > 1)
    try {
      process.kill(-pid, 'SIGKILL');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
};
const cash = journey === 'cash';
const worker = spawn(
  process.execPath,
  [
    join(web, 'node_modules/@playwright/test/cli.js'),
    'test',
    cash ? 'gate/verification.spec.ts' : 'gate/acq3b-member-leave.spec.ts',
    '--project=' + project,
    '--grep',
    cash ? 'F1 cash decision' : 'sq: sponsored facts',
    '--workers=1',
    '--retries=0',
    '--reporter=list',
  ],
  {
    cwd: web,
    detached: true,
    stdio: 'inherit',
    env: {
      ...process.env,
      F1_BROWSER_DIR: dir,
      F1_RUN: run,
      PW_PORT: String(port),
      STANDALONE_AUTOREBUILD: 'false',
    },
  }
);
const exit = new Promise(resolve => worker.once('exit', code => resolve(code)));
let receipt;
async function sessions() {
  const [result] = await admin`select count(*)::int as n from pg_stat_activity
    where datname=current_database() and pid in (${receipt.runtime.pid},${receipt.adminPid})`;
  return result.n;
}
async function waitForDisconnect(remaining) {
  if (!remaining || (await sessions()) === 0) return;
  await delay(100);
  return waitForDisconnect(remaining - 1);
}
try {
  const timeout = Date.now() + 300000;
  let hung = false,
    ready = false;
  async function observe() {
    if (Date.now() >= timeout) return;
    if (!ready && has('server'))
      ready = await fetch(readiness, {
        redirect: 'error',
        signal: AbortSignal.timeout(1200),
      }).then(
        r => r.ok,
        () => false
      );
    if (has('attested') && !receipt) {
      const launch = read('expected');
      assert.equal(launch.run, run);
      receipt = validate(dir, { ...launch, phase: 'server', pid: read('server').pid });
      assert.equal(receipt.login, 'interdomestik_e2e_runtime');
      assert.ok(receipt.adminPid > 0 && receipt.adminPid !== receipt.runtime.pid);
    }
    if (mode === 'negative' && has('acquisition') && ready && receipt) {
      const mark = read('acquisition');
      assert.equal(mark.kind, journey);
      assert.equal(mark.pid, receipt.pid);
      if (Date.now() - mark.at >= 10000) {
        const [waiting] =
          await admin`select state,wait_event from pg_stat_activity where pid=${receipt.runtime.pid}
          and datname=current_database() and xact_start<clock_timestamp()-interval '9 seconds'`;
        assert.deepEqual(
          { ...waiting },
          { state: 'idle in transaction', wait_event: 'ClientRead' }
        );
        hung = true;
        stop(receipt.pid);
        return;
      }
    }
    if (worker.exitCode !== null || worker.signalCode) return;
    await delay(100);
    return observe();
  }
  await observe();
  assert.ok(ready && receipt, 'unattested server or boot failure');
  assert.equal(hung, mode === 'negative', 'wrong hang outcome');
  if (hung) {
    if (cash) {
      const { attemptId, agentId } = read('attempt.json');
      const [proof] = await admin`select
        (select status from lead_payment_attempts where id=${attemptId}) as status,
        (select count(*)::int from audit_log where entity_id=${attemptId}) as audits,
        (select count(*)::int from notifications where user_id=${agentId}) as notices`;
      assert.deepEqual({ ...proof }, { status: 'pending', audits: 0, notices: 0 });
    }
    // Let the interrupted browser fixture execute its own cleanup.
    await Promise.race([exit, delay(30000, undefined, { ref: false })]);
  } else {
    assert.equal(worker.exitCode, 0);
    assert.ok(has('completed'), 'skipped or missing browser assertions');
  }
  console.log(
    'F1',
    journey,
    project,
    mode,
    receipt.pid,
    hung ? 'verified acquisition hang' : 'completed'
  );
} finally {
  if (has('server')) stop(read('server').pid);
  if (worker.exitCode === null && !worker.signalCode) stop(worker.pid);
  try {
    if (receipt) {
      await waitForDisconnect(50);
      assert.equal(await sessions(), 0, 'standalone PostgreSQL sessions survived');
    }
  } finally {
    await admin.end();
    rmSync(dir, { recursive: true, force: true });
  }
}
