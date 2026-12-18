import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { contractScratch } from './contract-test-scratch.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CONTRACT_DIR = 'scripts/ci';
const EXTRA_CONTRACT_FILES = Object.freeze(['scripts/check-modularity-guard.test.mjs']);
const NODE_TEST_ARGS = Object.freeze(['--test', '--test-concurrency=1']);
// These checker families account for roughly half the old core time in the #2127 Mac sample.
const CORE_CHECK = /^scripts\/ci\/(?:db-access-|screen-contract-check\.|server-mutation-check\.)/u;

// Guard-trust suites take precedence over the core split and keep their exact membership.
export const GUARD_TRUST_SHARDS = Object.freeze({
  authority: Object.freeze(['scripts/ci/db-access-required-authority.test.mjs']),
  candidate: Object.freeze(['scripts/ci/db-access-required-candidate.test.mjs']),
  'merge-guard-git': Object.freeze([
    'scripts/ci/db-access-required-merge.test.mjs',
    'scripts/ci/db-access-guard.test.mjs',
    'scripts/ci/db-access-git.test.mjs',
  ]),
  's2-workflow': Object.freeze([
    'scripts/ci/tenant-guard-s2-workflow.isolation.test.mjs',
    'scripts/ci/tenant-guard-s2-workflow.test.mjs',
  ]),
  'resolver-state': Object.freeze([
    'scripts/ci/tenant-guard.bundler-closure.test.mjs',
    'scripts/ci/tenant-guard.resolver-transitions.test.mjs',
    'scripts/ci/tenant-guard.resolver-trial.test.mjs',
  ]),
});

// Legacy DB-access guard assertions retired by the owner-authorized switch to the S″ tenant guard
// (2026-11-02), by exact file or exact test name. Their bytes stay unchanged (db-access-adoption
// hashes them; baseline604 and ADOPTION are never edited) and they still run at a historical
// checkout. They exercise the removed ci.yml protected_db_access step, or the legacy 604-entry and
// kernel-immutability policy. Successor coverage: tenant-guard*.test.mjs and
// tenant-guard-s2-workflow*.test.mjs.
export const RETIRED_LEGACY_FILES = Object.freeze([
  'scripts/ci/db-access-protected-bootstrap.test.mjs',
  'scripts/ci/db-access-protected-route.test.mjs',
  'scripts/ci/db-access-resolver-transition-ci.test.mjs',
]);
export const RETIRED_LEGACY_TESTS = Object.freeze({
  'scripts/ci/db-access-guard.test.mjs': Object.freeze([
    'actual production CLI authenticates root epoch and preserves 604 original entries',
    'existing guard remains selected by mandatory lanes and baseline bytes stay historical',
  ]),
  'scripts/ci/db-access-git.test.mjs': Object.freeze([
    'candidate-local hostile PATH never executes during real fixtures, trust or production CLI',
  ]),
});

const byCodeUnit = (a, b) => (a < b ? -1 : Number(a > b));
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
const testDeclarations = (source, name) =>
  source.match(new RegExp(`\\btest\\(\\s*(['"\`])${escapeRegExp(name)}\\1`, 'gu'))?.length ?? 0;

// The contract glob: every scripts/ci/*.test.mjs plus the extra files, before retirement.
export function listContractTestFiles(root = REPO_ROOT) {
  const files = fs
    .readdirSync(path.join(root, CONTRACT_DIR), { withFileTypes: true })
    .filter(entry => !entry.name.startsWith('.') && entry.name.endsWith('.test.mjs'))
    .map(entry => `${CONTRACT_DIR}/${entry.name}`);
  return [...files, ...EXTRA_CONTRACT_FILES].sort((a, b) => a.localeCompare(b));
}

// A retired file or test that is missing, renamed or ambiguous fails closed: retirement never
// silently widens to anything but the named legacy assertions.
function retirement(root, all) {
  const present = new Set(all);
  const files = [...RETIRED_LEGACY_FILES, ...Object.keys(RETIRED_LEGACY_TESTS)];
  const missing = files.filter(file => !present.has(file));
  if (missing.length > 0) throw new Error(`retired legacy files missing: ${missing.join(', ')}`);
  const sources = new Map(all.map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  const skipArgs = [];
  for (const [file, names] of Object.entries(RETIRED_LEGACY_TESTS)) {
    for (const name of names) {
      const declared = [...sources].filter(([, source]) => testDeclarations(source, name) > 0);
      if (
        declared.length !== 1 ||
        declared[0][0] !== file ||
        testDeclarations(sources.get(file), name) !== 1
      ) {
        throw new Error(`retired legacy test is not declared exactly once in ${file}: ${name}`);
      }
      skipArgs.push(`--test-skip-pattern=^${escapeRegExp(name)}$`);
    }
  }
  return { files: new Set(RETIRED_LEGACY_FILES), skipArgs };
}

export function contractTestPlan(root = REPO_ROOT, { splitCore = true } = {}) {
  const all = listContractTestFiles(root);
  const present = new Set(all);
  const guardTrust = Object.values(GUARD_TRUST_SHARDS).flat();
  const missing = guardTrust.filter(file => !present.has(file));
  if (missing.length > 0) {
    throw new Error(`guard-trust contract files missing: ${missing.join(', ')}`);
  }
  if (new Set(guardTrust).size !== guardTrust.length) {
    throw new Error('guard-trust contract shards overlap');
  }
  const retired = retirement(root, all);
  if (guardTrust.some(file => retired.files.has(file))) {
    throw new Error('a guard-trust shard names a retired legacy file');
  }
  const excluded = new Set([...guardTrust, ...retired.files]);
  const core = all.filter(file => !excluded.has(file));
  const ordinary = [];
  const checks = [];
  for (const file of core) (CORE_CHECK.test(file) ? checks : ordinary).push(file);

  // Interleave the ordered files to spread test families across both local workers.
  if (splitCore) ordinary.sort(byCodeUnit);
  const coreShards = splitCore
    ? {
        'core-a': ordinary.filter((_, index) => index % 2 === 0),
        'core-b': ordinary.filter((_, index) => index % 2 === 1),
      }
    : { core: ordinary };
  const shards = { ...coreShards, 'core-checks': checks, ...GUARD_TRUST_SHARDS };
  return { all, core, retired: [...retired.files], skipArgs: retired.skipArgs, shards };
}

function runShard(root, name, files, { capture, skipArgs = [], testArgs = [] }) {
  const started = Date.now();
  // A shard is always its own top-level test runner, even when launched from inside one.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const chunks = [];
  let failed = false;
  let finished = false;
  const reportError = error => {
    failed = true;
    const message = `${error.stack ?? error.message}\n`;
    if (capture) chunks.push(Buffer.from(message));
    else process.stderr.write(message);
  };
  const outcome = (code, signal) => ({
    name,
    files: files.length,
    code,
    signal,
    error: failed,
    seconds: (Date.now() - started) / 1000,
    output: Buffer.concat(chunks),
  });
  let scratch;
  let child;
  try {
    scratch = contractScratch(env);
    child = spawn(process.execPath, [...NODE_TEST_ARGS, ...skipArgs, ...testArgs, ...files], {
      cwd: root,
      env,
      detached: scratch.detached,
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });
  } catch (error) {
    reportError(error);
    const result = Promise.resolve(scratch?.cleanup())
      .catch(reportError)
      .then(() => outcome(null, null));
    return { stop() {}, result };
  }
  try {
    scratch.register?.(child.pid); // Same tick as the spawn, so an enclosing run can end it.
  } catch (error) {
    reportError(error);
  }
  if (capture) {
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.stderr.on('data', chunk => chunks.push(chunk));
  }
  child.on('error', reportError);
  // Cleanup starts when the runner exits, not when its stdio closes: a descendant that keeps a
  // pipe open must not postpone the bounded wait. Captured output then drains for at most 2 s.
  const closed = new Promise(resolve => child.once('close', resolve));
  const result = new Promise(resolve => {
    let ended = false;
    const end = async (code, signal) => {
      if (ended) return; // 'close' alone ends a runner that failed to spawn.
      ended = true;
      try {
        await scratch.cleanup(child.pid);
      } catch (error) {
        reportError(error);
      }
      const drained = await Promise.race([
        closed.then(() => true),
        delay(2000, false, { ref: false }),
      ]);
      if (!drained) {
        child.stdout?.destroy();
        child.stderr?.destroy();
      }
      finished = true;
      resolve(outcome(code, signal));
    };
    child.once('exit', end).once('close', end);
  });
  let escalation;
  const signalChild = signal => {
    try {
      scratch.stop(child, signal);
    } catch (error) {
      reportError(error);
    }
  };
  return {
    // An interrupted runner that ignores the signal is killed after 5 s, with its group.
    stop(signal) {
      if (finished) return;
      signalChild(signal);
      escalation ??= setTimeout(() => {
        if (!finished) signalChild('SIGKILL');
      }, 5000).unref();
    },
    result,
  };
}

const passed = outcome => outcome.code === 0 && outcome.signal === null && !outcome.error;

async function waitForShards(running, onResult = outcome => outcome) {
  let interrupted = false;
  const stop = signal => {
    interrupted = true;
    for (const shard of running) shard.stop(signal);
  };
  process.on('SIGINT', stop).on('SIGTERM', stop);
  try {
    const outcomes = await Promise.all(running.map(({ result }) => result.then(onResult)));
    return { outcomes, interrupted };
  } finally {
    process.off('SIGINT', stop).off('SIGTERM', stop);
  }
}

// Run every nonempty shard concurrently, each serialized internally. An empty shard must never
// start Node's test auto-discovery, whether empty by plan or narrowed by the caller's selector.
export async function runParallel({
  root = REPO_ROOT,
  write = text => process.stdout.write(text),
  select,
  testArgs,
  splitCore = true,
} = {}) {
  const { shards, skipArgs } = contractTestPlan(root, { splitCore });
  const grouped = process.env.GITHUB_ACTIONS === 'true';
  const running = Object.entries(shards)
    .map(([name, files]) => [name, select ? select(files) : files])
    .filter(([, files]) => files.length > 0)
    .map(([name, files]) => runShard(root, name, files, { capture: true, skipArgs, testArgs }));
  const { outcomes, interrupted } = await waitForShards(running, outcome => {
    write(grouped ? `::group::contract shard ${outcome.name}\n` : `--- shard ${outcome.name}\n`);
    write(outcome.output.toString('utf8'));
    if (grouped) write('::endgroup::\n');
    return outcome;
  });
  for (const outcome of outcomes) {
    const status = passed(outcome)
      ? 'pass'
      : `FAIL (code=${outcome.code} signal=${outcome.signal})`;
    write(
      `contract shard ${outcome.name}: ${status}; ${outcome.files} file(s); ${outcome.seconds ?? 0}s\n`
    );
  }
  return !interrupted && outcomes.every(passed) ? 0 : 1;
}

async function runSerial(root, files, skipArgs, capture) {
  const { outcomes, interrupted } = await waitForShards([
    runShard(root, 'serial', files, { capture, skipArgs }),
  ]);
  return !interrupted && passed(outcomes[0]) ? 0 : 1;
}

// `capture` keeps a nested runner's output out of the caller's stream (used by the contract tests).
export async function main(argv, root = REPO_ROOT, { capture = false } = {}) {
  const [mode, shard] = argv;
  if (mode === 'z620' && shard === undefined) {
    return runSerial(root, ['scripts/ci/z620-runner.test.mjs'], [], capture);
  }
  if (mode === 'parallel') return runParallel({ root });
  const { core, shards, skipArgs } = contractTestPlan(root);
  const serial = files => runSerial(root, files, skipArgs, capture);
  // The serial lanes keep their original membership for local and Z620 parity.
  if (mode === 'all') return serial(Object.values(shards).flat().sort(byCodeUnit));
  if (mode === 'core') return serial(core);
  if (mode === 'guard-trust' && shard === undefined) {
    return serial(Object.values(GUARD_TRUST_SHARDS).flat());
  }
  if (mode === 'guard-trust' && Object.hasOwn(GUARD_TRUST_SHARDS, shard)) {
    return serial(GUARD_TRUST_SHARDS[shard]);
  }
  if (mode === 'list' && Object.hasOwn(shards, shard)) {
    process.stdout.write(`${shards[shard].join('\n')}\n`);
    return 0;
  }
  console.error(
    'Usage: node scripts/ci/contract-test-shards.mjs <all|parallel|core|guard-trust [shard]|list <shard>|z620>'
  );
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
