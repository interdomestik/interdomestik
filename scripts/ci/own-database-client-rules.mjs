// CHK-13 (R-13), part (b): the predicates and per-kind checks for the reviewed inventory.
// The checker is excluded by its exact path and loads no driver (tested).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownerWorkflowProblems } from './own-database-client-workflow.mjs';

export { ownerWorkflowProblems };

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const RULES_MODULE = 'scripts/ci/own-database-client-rules.mjs';

// Script roots, package script folders and roots, the repository root, and the pg16 test lane.
const EXTENSIONS = '(?:[cm]?[jt]s|sh|bash|zsh|py)';
export const SCOPE = new RegExp(
  String.raw`^(?:(?:scripts|tools|ops|apps\/web\/scripts)\/.+|packages\/[^/]+\/(?:test\/pg16|src\/scripts)\/.+|packages\/[^/]+\/[^/]+|[^/]+)\.${EXTENSIONS}$`,
  'u'
);
const PG16 = /^packages\/[^/]+\/test\/pg16\//u;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]s$|\.d\.[cm]?ts$/u;

const DRIVER = String.raw`(?:postgres|pg|pg-pool|drizzle-orm\/(?:postgres-js|node-postgres|pg-proxy|pglite|neon-http|neon-serverless|vercel-postgres|xata-http|aws-data-api\/pg))(?:\/[^'"\x60\s]*)?`;
const PYTHON_DRIVER = /^[ \t]*(?:import|from)[ \t]+(?:psycopg2?|asyncpg|pg8000|sqlalchemy)\b/mu;
const COMMAND = /\b(?:psql|pg_dump|pg_dumpall|pg_restore|pgcli|createdb|dropdb)\b/gu;
const NAMES_CLIENT = [
  new RegExp(String.raw`['"\x60]${DRIVER}['"\x60]`, 'u'),
  PYTHON_DRIVER,
  /\b(?:psql|pg_dump|pg_dumpall|pg_restore|pgcli|createdb|dropdb)\b/u,
  /\bDATABASE_URL\b(?!_)/u,
];
// Loading a driver: import, side-effect import, export-from, dynamic import, require.
const LOADS_DRIVER = new RegExp(
  [
    String.raw`\b(?:from|import)\s*['"\x60]${DRIVER}['"\x60]`,
    String.raw`\b(?:import|require)\s*\(\s*['"\x60]${DRIVER}['"\x60]\s*\)`,
  ].join('|'),
  'u'
);
// A write or schema statement.
const WRITES = [
  /\b(?:insert\s+into|delete\s+from|truncate|grant|revoke)\b/iu,
  /\bdrop\s+(?:table|type|index|schema|policy|database|role|function|trigger|view)\b/iu,
  /\balter\s+(?:table|role|type|database|policy|default|system)\b/iu,
  /\bcreate\s+(?:table|index|policy|role|database|function|trigger|extension|schema|view)\b/iu,
  /\bcopy\s+\S+\s+from\b/iu,
  /\bupdate\s+"?[a-z_.]+"?\s+set\b/iu,
];
export const WRITE = Object.freeze({ test: source => WRITES.some(write => write.test(source)) });

// The one owner operation, pinned here so that the JSON cannot add another.
export const OWNER_OPERATIONS = Object.freeze([
  Object.freeze({
    path: 'scripts/ci/runtime-attestation/enrol-staging.mjs',
    operation: 'ida.u2e.staging-enrol.v1',
    workflow: '.github/workflows/staging-runtime-attestation-enrol.yml',
    job: 'enrol',
    modules: Object.freeze(['scripts/ci/runtime-attestation/enrol-core.mjs']),
  }),
]);
// Only these modules stand under another entry instead of their own: the owner operation's.
export const PINNED_MODULES = new Set(OWNER_OPERATIONS.flatMap(operation => operation.modules));

export const namesClient = source => NAMES_CLIENT.some(pattern => pattern.test(source));
export const loadsDriver = source => LOADS_DRIVER.test(source) || PYTHON_DRIVER.test(source);
const commands = source => [...source.matchAll(COMMAND)];

export function scriptFiles() {
  const listed = spawnSync(
    '/usr/bin/git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate'],
    { cwd: root, encoding: 'utf8' }
  );
  assert.equal(listed.status, 0, listed.stderr);
  return listed.stdout
    .split('\0')
    .filter(
      file =>
        file !== RULES_MODULE &&
        SCOPE.test(file) &&
        (PG16.test(file) || !TEST_FILE.test(file)) &&
        existsSync(join(root, file))
    );
}

function checkNoDriver(entry, source) {
  assert.equal(loadsDriver(source), false, `${entry.path}: loads no driver`);
  assert.deepEqual(commands(source), [], `${entry.path}: runs no client command`);
}

function checkNoClient(entry, source) {
  checkNoDriver(entry, source);
  assert.equal(WRITE.test(source), false, `${entry.path}: holds no write statement`);
}

function checkReadOnly(entry, source) {
  assert.match(source, /\brunReadOnlyReport\b/u, `${entry.path}: report through the runner`);
  assert.doesNotMatch(source, /\.unsafe\s*\(/u, `${entry.path}: no statement outside it`);
  assert.deepEqual(commands(source), [], entry.path);
  assert.equal(WRITE.test(source), false, entry.path);
}

// Pinned heredoc bodies open one client on the given URL, run `select 1`, and close it.
export const PINNED_PROBE_BODIES = new Set([
  '32e877f3131046ec5898821b6d44b3cb7197a3e067bc052ae1415dfb6bcb24b8',
]);
// Pin each construct's keyword and text from the enclosing function header to its `fi` or `done`.
// This covers both the initial `if` and the `until` loop, including their retry settings.
export const PINNED_PROBE_CONSTRUCTS = Object.freeze({
  'scripts/m4-gatekeeper.sh': Object.freeze([
    Object.freeze(['if', '94846577068ebb19633a1a3cefb8afb367781496cc2c13714158d22c472c1e14']),
    Object.freeze(['until', '63dba2366149cbe9eff03618649a918cc3a8051962b1f5df0a3ae378ed7dfccf']),
  ]),
});
const sha256 = text => createHash('sha256').update(text).digest('hex');
const FUNCTION = /^[A-Za-z_][\w-]*\(\) \{$/u;
const CLOSER = Object.freeze({ if: ['then', 'fi'], until: ['do', 'done'] });

// Read the heredoc and its same-indent `then`/`do` and `fi`/`done` with the enclosing function.
export function probeConstructs(source) {
  const lines = source.split('\n');
  const found = [];
  for (let at = 0; at < lines.length; at += 1) {
    const head = /^([ \t]*)(if|until|while) node - <<'NODE'$/u.exec(lines[at]);
    if (!head) continue;
    const [, indent, keyword] = head;
    const [open, close] = CLOSER[keyword] ?? [];
    const bodyEnd = lines.indexOf('NODE', at + 1);
    const last = bodyEnd < 0 ? -1 : lines.indexOf(`${indent}${close}`, bodyEnd + 1);
    const opened = bodyEnd >= 0 && lines[bodyEnd + 1] === `${indent}${open}`;
    const header = lines.findLastIndex((line, index) => index < at && FUNCTION.test(line));
    found.push({
      keyword,
      body: bodyEnd < 0 ? '' : lines.slice(at + 1, bodyEnd).join('\n'),
      text: opened && last > bodyEnd && header >= 0 ? lines.slice(header, last + 1).join('\n') : '',
    });
  }
  return found;
}

// Every heredoc loading a driver must be the pinned condition of its pinned construct.
export function checkProbe(entry, source) {
  const pinned = PINNED_PROBE_CONSTRUCTS[entry.path];
  assert.ok(pinned, `${entry.path}: not a pinned probe`);
  const heredocs = [...source.matchAll(/<<-?'?(\w+)'?\n([\s\S]*?)\n[ \t]*\1$/gmu)];
  const drivers = heredocs.map(match => match[2]).filter(loadsDriver);
  const constructs = probeConstructs(source);
  assert.equal(drivers.length, pinned.length, `${entry.path}: probes`);
  assert.deepEqual(
    constructs.map(construct => construct.body),
    drivers,
    `${entry.path}: each probe is a condition`
  );
  let outside = source;
  for (const match of heredocs) outside = outside.replace(match[0], '');
  assert.equal(loadsDriver(outside), false, `${entry.path}: no driver outside the probes`);
  assert.deepEqual(commands(source), [], `${entry.path}: runs no client command`);
  for (const script of drivers) {
    assert.ok(PINNED_PROBE_BODIES.has(sha256(script)), `${entry.path}: a reviewed probe body`);
  }
  assert.deepEqual(
    constructs.map(construct => [construct.keyword, sha256(construct.text)]),
    pinned.map(([keyword, digest]) => [keyword, digest]),
    `${entry.path}: each probe stands in its reviewed if or until construct`
  );
}

// Local container status only. `pg_isready` is a status command.
export function checkContainerLocal(entry, source) {
  checkNoClient(entry, source);
  assert.doesNotMatch(source, /\bDATABASE_URL\b(?!_)/u, `${entry.path}: reads no URL`);
}

// Pin the verification machine's one catalogue read over a socket in its local container.
export const PINNED_READ_PROBES = Object.freeze({
  'scripts/ci/verify-machine-docker.mjs':
    '8a0d0ab5980d59a056e3cfc3073a49f46eff4a3df30d9a78d08492a3d59f88d5',
});

// Adapters pinned the same way: each uses the guarded client it is given and opens none.
// Drizzle's string and config overloads would connect, so the reviewed text is the promise.
export const PINNED_ADAPTERS = Object.freeze({
  'packages/database/test/pg16/journal-migrator.ts':
    '2fca263a0d67cf0b779f76ed6679c71f32ea5cace4e31c6611f4633b995d5ad4',
  'packages/database/test/pg16/wp16-1-runtime-grants-access.ts':
    '25940bc8290a3db56d439bea73a82264758b40035f5a57d1126a5d1fe2e14c9c',
  'packages/database/test/pg16/wp16-1-runtime-grants-rollback.ts':
    '854f4bd7fe285d119b1b4fa7de41d98356053b73809f5941d7a0355a5ed30deb',
});

const SEED_ADMISSION = 'packages/database/test/pg16/seed-golden-first-build-admission.test.ts';
// The WP-16.1 role fixture accepts the dedicated PG16 release endpoint through the same guard.
const PINNED_GUARDED = Object.freeze({
  [SEED_ADMISSION]: 'c0fa7c62539094b9a567824275c7a246a9edbdf8e5d11969a4a596fcfedbb7a4',
  'packages/database/test/pg16/seed-golden-first-build-baseline.test.ts':
    '6b26099f131ec27befa68ebc7591d61b7178633d7d49706b867587aa8dcc9d28',
  'packages/database/test/pg16/seed-golden-first-build-sessions.test.ts':
    '798e45f5dcba6686c9b6d72c300622a2ff42105b177b5865c3ab805444429642',
  'packages/database/test/pg16/seed-golden-first-build.fixture.ts':
    'a216beefc6fa1b40e75f2b64d44ba31c849bd50a348d39356c91684349d5d33a',
  'packages/database/test/pg16/wp16-1-runtime-grants-opt-out.ts':
    'def536f99940919683e3996d89be2fda35fd9a67949fd2ce6e314d2ff0787f9b',
  'packages/database/test/pg16/wp16-1-runtime-grants.test-support.ts':
    'b4085603dd244e073d4d43586b1c1437c70f8afdca5b534274dbcb80e964f6c4',
});
// The release entry point applies journaled migrations through admin connection preflight.
const PINNED_RELEASE_MIGRATIONS = Object.freeze({
  'scripts/ci/migration-phase/run.mjs':
    'b8834310d86d91aa8d676abe68c0006687336da16ee09753bc6c7da07a68ab29',
});

const pinnedCheck = (pins, what) => (entry, source) => {
  assert.ok(Object.hasOwn(pins, entry.path), `${entry.path}: not a pinned ${what}`);
  assert.equal(sha256(source), pins[entry.path], `${entry.path}: changed since its review`);
};
export const checkPinnedReadProbe = pinnedCheck(PINNED_READ_PROBES, 'probe');
export const checkClientAdapter = pinnedCheck(PINNED_ADAPTERS, 'adapter');
const checkGuardedPin = pinnedCheck(PINNED_GUARDED, 'guarded script');
const checkReleaseMigration = pinnedCheck(PINNED_RELEASE_MIGRATIONS, 'release migration');

function checkOwnerOperation(entry) {
  const pinned = OWNER_OPERATIONS.find(operation => operation.path === entry.path);
  assert.ok(pinned, `${entry.path}: not a pinned owner operation`);
  assert.deepEqual(
    { operation: entry.operation, workflow: entry.workflow, modules: entry.modules },
    { operation: pinned.operation, workflow: pinned.workflow, modules: [...pinned.modules] }
  );
  const workflow = readFileSync(join(root, entry.workflow), 'utf8');
  assert.deepEqual(ownerWorkflowProblems(workflow, pinned), [], entry.workflow);
  for (const module of entry.modules) {
    assert.equal(loadsDriver(readFileSync(join(root, module), 'utf8')), false, module);
  }
}

// R-13 admits direct factory imports and the role script's loader.
export const FACTORY_IMPORT_MODULE = /['"](?:\.\.?\/)+(?:src\/)?disposable-client(?:\.ts)?['"]/u;
export const FACTORY_IMPORT_ROLE =
  /\bimport\s*\{\s*openGuardedClient\s*\}\s*from\s*['"](?:\.\.?\/)+e2e-runtime-role\.mjs['"]/u;
const FACTORY_CALL = /\b(?:withDisposableClient|openDisposableClient|openGuardedClient)\s*[(<]/u;

export function checkGuarded(entry, source) {
  const imports = FACTORY_IMPORT_MODULE.test(source) || FACTORY_IMPORT_ROLE.test(source);
  assert.ok(imports, `${entry.path}: imports the guarded factory`);
  assert.match(source, FACTORY_CALL, `${entry.path}: opens clients through it`);
  checkNoDriver(entry, source);
}

// Discount reviewed type and adapter imports, including child source, only after the full pin.
const PINNED_GUARDED_IMPORT =
  /^[ \t]*import (?:type postgres from ['"]postgres['"]|\{ drizzle \} from ['"]drizzle-orm\/postgres-js['"]);$/gmu;

function checkPinnedGuarded(entry, source) {
  checkGuardedPin(entry, source);
  if (entry.path === SEED_ADMISSION) {
    assert.match(source, /^import \{ withScratchDatabase \} from '\.\/scratch-database';$/mu);
    assert.match(source, /\bwithScratchDatabase\([\s\S]+?\{ loopbackOnly: true \}/u);
    return checkNoDriver(entry, source);
  }
  checkGuarded(entry, source.replace(PINNED_GUARDED_IMPORT, ''));
}

// Each kind's promise, checked against the file itself; an unknown kind is refused.
function checkKind(entry, source) {
  switch (entry.kind) {
    case 'launcher':
    case 'contract':
      return checkNoClient(entry, source);
    case 'read-only':
      return checkReadOnly(entry, source);
    case 'probe':
      return checkProbe(entry, source);
    case 'container-local':
      return checkContainerLocal(entry, source);
    case 'pinned-read-probe':
      return checkPinnedReadProbe(entry, source);
    case 'owner-operation':
      return checkOwnerOperation(entry);
    case 'guarded':
      return checkGuarded(entry, source);
    case 'pinned-guarded':
      return checkPinnedGuarded(entry, source);
    case 'client-adapter':
      return checkClientAdapter(entry, source);
    case 'pinned-release-migration':
      checkNoClient(entry, source);
      return checkReleaseMigration(entry, source);
    default:
      return assert.fail(`${entry.path}: kind ${entry.kind}`);
  }
}

/** Applies the entry's kind to `source`; throws an assertion error when a promise is broken. */
export function checkEntry(entry, source) {
  assert.ok(entry.reason?.length >= 40, `${entry.path}: reason`);
  if (entry.kind !== 'owner-operation') {
    assert.equal(entry.modules, undefined, `${entry.path}: only the owner operation has modules`);
  }
  checkKind(entry, source);
}
