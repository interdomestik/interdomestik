// CHK-13 (R-13): inventories client scripts; this checker is excluded by path and loads no driver.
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
const EXTENSIONS = '(?:[cm]?[jt]s|sh|bash|zsh|py)';
export const SCOPE = new RegExp(
  String.raw`^(?:(?:scripts|tools|ops|apps\/web\/scripts)\/.+|packages\/[^/]+\/(?:test\/pg|src\/scripts)\/.+|packages\/[^/]+\/[^/]+|[^/]+)\.${EXTENSIONS}$`,
  'u'
);
const PG = /^packages\/[^/]+\/test\/pg\//u;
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
const LOADS_DRIVER = new RegExp([
  String.raw`\b(?:from|import)\s*['"\x60]${DRIVER}['"\x60]`,
  String.raw`\b(?:import|require)\s*\(\s*['"\x60]${DRIVER}['"\x60]\s*\)`,
].join('|'), 'u');
const WRITES = [
  /\b(?:insert\s+into|delete\s+from|truncate|grant|revoke)\b/iu,
  /\bdrop\s+(?:table|type|index|schema|policy|database|role|function|trigger|view)\b/iu,
  /\balter\s+(?:table|role|type|database|policy|default|system)\b/iu,
  /\bcreate\s+(?:table|index|policy|role|database|function|trigger|extension|schema|view)\b/iu,
  /\bcopy\s+\S+\s+from\b/iu,
  /\bupdate\s+"?[a-z_.]+"?\s+set\b/iu,
];
export const WRITE = Object.freeze({ test: source => WRITES.some(write => write.test(source)) });
const resetDirectory = 'packages/database/src/staging-pg17-reset';
const resetModules = [
  'scripts/ci/staging-db-reset.mjs', 'scripts/ci/staging-db-reset-control.mjs',
  'packages/database/src/migration-ledger-catalog.ts',
  'packages/database/src/release-journal-ledger.ts',
  'packages/database/src/release-wp08-owner-admission.ts',
  'packages/database/src/seed-first-build/classify.ts',
  'packages/database/src/staging-pg17-fresh-release.ts',
  ...['authority', 'catalog', 'closure', 'evidence', 'inventory', 'provenance', 'readback',
    'session', 'transaction'].map(name => `${resetDirectory}/${name}.ts`),
];
// Owner operations are pinned here so the inventory alone cannot admit another.
export const OWNER_OPERATIONS = Object.freeze([
  Object.freeze({
    path: 'scripts/ci/runtime-attestation/enrol-staging.mjs',
    operation: 'ida.u2e.staging-enrol.v1',
    workflow: '.github/workflows/staging-runtime-attestation-enrol.yml',
    job: 'enrol',
    modules: Object.freeze(['scripts/ci/runtime-attestation/enrol-core.mjs']),
  }),
  Object.freeze({
    path: 'scripts/ci/runtime-attestation/a1-runtime-recovery.mjs',
    operation: 'ida.a1.staging-runtime-recovery.v1',
    workflow: '.github/workflows/staging-a1-runtime-recovery.yml',
    job: 'recover',
    modules: Object.freeze([
      'scripts/ci/runtime-attestation/a1-staging-authority.mjs',
      'scripts/ci/runtime-attestation/enrol-core.mjs',
      'scripts/ci/runtime-attestation/enrol-privileges.mjs',
    ]),
  }),
  Object.freeze({
    path: 'scripts/ci/staging-db-reset-dispatch.mjs',
    operation: 'ida.a1.staging-reset.v1',
    workflow: '.github/workflows/staging-db-reset.yml',
    job: 'staging-reset',
    modules: Object.freeze([...resetModules, `${resetDirectory}/drop.ts`, `${resetDirectory}/protected.ts`]),
  }),
  Object.freeze({
    path: 'scripts/ci/staging-db-reset-readback.mjs',
    operation: 'ida.a1.staging-reset-readback.v1',
    workflow: '.github/workflows/staging-db-reset-readback.yml',
    job: 'staging-reset-readback',
    modules: Object.freeze(resetModules),
  }),
]);
export const PINNED_MODULES = new Set(OWNER_OPERATIONS.flatMap(operation => operation.modules));
export const namesClient = source => NAMES_CLIENT.some(pattern => pattern.test(source));
export const loadsDriver = source => LOADS_DRIVER.test(source) || PYTHON_DRIVER.test(source);
const commands = source => [...source.matchAll(COMMAND)];
export function scriptFiles() {
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate'];
  const listed = spawnSync('/usr/bin/git', args, { cwd: root, encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  return listed.stdout
    .split('\0')
    .filter(
      file =>
        file !== RULES_MODULE &&
        SCOPE.test(file) &&
        (PG.test(file) || !TEST_FILE.test(file)) &&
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
  'packages/database/test/pg/journal-migrator.ts':
    '2fca263a0d67cf0b779f76ed6679c71f32ea5cace4e31c6611f4633b995d5ad4',
  'packages/database/test/pg/wp16-1-runtime-grants-access.ts':
    '5023ed4339cc37852841cdec8b069b55c5c4ab21fa728dfedcc6f4093f82c9a1',
  'packages/database/test/pg/wp16-1-runtime-grants-rollback.ts':
    '854f4bd7fe285d119b1b4fa7de41d98356053b73809f5941d7a0355a5ed30deb',
});
const SEED_ADMISSION = 'packages/database/test/pg/seed-golden-first-build-admission.test.ts';
const PINNED_GUARDED = Object.freeze({
  [SEED_ADMISSION]: 'a3ea98aaa3dc068fe1b6a693f7e56f87dec96609bdde32231a8bb027cdd219f7',
  'packages/database/test/pg/seed-golden-first-build-baseline.test.ts':
    '2370ae690c475c17033cb51f89307ae63ffedd453c84385144f6d79ff3e27087',
  'packages/database/test/pg/seed-golden-first-build-sessions.test.ts':
    '5ef4ee1cd90ad9a101ab4aa7b0409f5ad28cddee1064722c39201510fb7bc7b5',
  'packages/database/test/pg/seed-golden-first-build.fixture.ts':
    'ce9456c3e29625d28e2f593e25d4ce398f5f3cd5e40737dd2d45b81be59fa4e9',
  'packages/database/test/pg/wp16-1-runtime-grants-opt-out.ts':
    'def536f99940919683e3996d89be2fda35fd9a67949fd2ce6e314d2ff0787f9b',
  'packages/database/test/pg/wp16-1-runtime-grants.test-support.ts':
    '2548b462d5d2f379044cf7bb846f58c16190358b995fc1264f9982a15b56f025',
});
const PINNED_RELEASE_MIGRATIONS = Object.freeze({
  'scripts/ci/migration-phase/run.mjs':
    'e75668d0c7407359b10ac064b16d553e1c636b4dd8ed21d8dd755f738ed2b066',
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
const CAPACITY_IMPORT =
  "import { withDisposableClient } from '../../../packages/database/src/disposable-client.ts';";
export const FACTORY_IMPORT_MODULE = /['"](?:\.\.?\/)+(?:src\/)?disposable-client(?:\.ts)?['"]/u;
export const FACTORY_IMPORT_ROLE =
  /\bimport\s*\{\s*openGuardedClient\s*\}\s*from\s*['"](?:\.\.?\/)+e2e-runtime-role\.mjs['"]/u;
const FACTORY_CALL = /\b(?:withDisposableClient|openDisposableClient|openGuardedClient)\s*[(<]/u;
export function checkGuarded(entry, source) {
  const imports =
    entry.path === 'scripts/ci/pool-proof/capacity.mjs'
      ? source.split('\n').includes(CAPACITY_IMPORT)
      : FACTORY_IMPORT_MODULE.test(source) || FACTORY_IMPORT_ROLE.test(source);
  assert.ok(imports, `${entry.path}: imports the guarded factory`);
  assert.match(source, FACTORY_CALL, `${entry.path}: opens clients through it`);
  checkNoDriver(entry, source);
}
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
