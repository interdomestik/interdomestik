// Scratch-only child process for the release-identity concurrency tests: one door invocation with
// named pause points. It prints one line per event and waits for "go" at a requested pause.
import { spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { runDoor } from './release-identity/door.mjs';
import { acquireDoorLock } from './release-identity/lock.mjs';

const cfg = JSON.parse(process.argv[2]);
const out = (event, detail = '') => process.stdout.write(`${event} ${detail}\n`);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const goQueue = [];
let goWaiter = null;
const rl = createInterface({ input: process.stdin });
rl.on('line', line => {
  const waiter = goWaiter;
  goWaiter = null;
  if (waiter) waiter(line);
  else goQueue.push(line);
});
rl.on('close', () => {
  if (goWaiter) process.exit(9);
});
const nextGo = () =>
  goQueue.length > 0
    ? Promise.resolve(goQueue.shift())
    : new Promise(resolve => (goWaiter = resolve));
const pauses = new Set(cfg.pauses ?? []);
const hooks = {
  async point(name) {
    if (!pauses.has(name)) return;
    out('PAUSED', name);
    await nextGo();
  },
};

let announced = false;
function waiting(path) {
  return acquireDoorLock(path).catch(error => {
    if (error.message !== 'DOOR_BUSY') throw error;
    if (!announced) out('WAITING');
    announced = true;
    return sleep(10).then(() => waiting(path));
  });
}

// Mutation: a lock that locks nothing.
const noLock = () => Promise.resolve({ assertAlive() {} });
const leakFailure = code => new Error(code === 75 || code === 1 ? 'DOOR_BUSY' : 'DOOR_LOCK_ERROR');
// Mutation: a lock whose descriptor is also handed to a long-lived worker (what must never happen).
async function leakingLock(path) {
  const fd = openSync(path, 'r+');
  const helper =
    process.platform === 'darwin'
      ? ['/usr/bin/lockf', ['-s', '-t', '0', '3']]
      : ['/usr/bin/flock', ['-n', '3']];
  await new Promise((resolve, reject) => {
    spawn(helper[0], helper[1], { stdio: ['ignore', 'ignore', 'ignore', fd] }).once('exit', code =>
      code === 0 ? resolve() : reject(leakFailure(code))
    );
  });
  const worker = spawn('/bin/sleep', ['120'], { stdio: ['ignore', 'ignore', 'ignore', fd] });
  out('WORKER', worker.pid);
  closeSync(fd);
  return { assertAlive() {} };
}

let acquire = cfg.wait ? waiting : acquireDoorLock;
if (cfg.mutation === 'nolock') acquire = noLock;
if (cfg.mutation === 'leak') acquire = leakingLock;
const inner = acquire;
acquire = async path => {
  const lock = await inner(path);
  out('ACQUIRED');
  if (cfg.worker) out('WORKER', spawn('/bin/sleep', ['120'], { stdio: 'ignore' }).pid);
  return lock;
};

try {
  const result = await runDoor({
    root: cfg.root,
    storeDir: cfg.storeDir,
    key: cfg.key,
    envelopeBytes: readFileSync(cfg.envelopeFile),
    signature: readFileSync(cfg.signatureFile),
    acquire,
    hooks,
    reconcile: () =>
      cfg.reconcile
        ? Promise.resolve(cfg.reconcile)
        : Promise.reject(new Error('RECONCILIATION_UNAVAILABLE')),
    executor: ({ generation }) => {
      writeFileSync(
        join(cfg.effects, `effect.${cfg.role ?? 'x'}.${generation}.${process.pid}`),
        String(Date.now())
      );
      out('EFFECT', generation);
      return Promise.resolve({ outcome: 'committed' });
    },
  });
  out('END', `${result.generation} ${result.outcome}`);
  process.exit(0);
} catch (error) {
  out(error.message === 'DOOR_BUSY' ? 'BUSY' : 'ERROR', error.message);
  process.exit(error.message === 'DOOR_BUSY' ? 3 : 2);
}
