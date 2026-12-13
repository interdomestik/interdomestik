import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const root = new URL('../../', import.meta.url);
const sources = /\.(?:[jt]sx?|[cm][jt]s)$/u;
const laneKey = /^(?:CI|GITHUB_ACTIONS|RUNNER_.*|E2E_LANE|PW_EVIDENCE_LANE|PW_FAST_GATES)$/u;
const allow = Object.freeze({
  // Frozen exceptions are keyed by E2E-relative path, line and exact expression.
  'door-7b/credential-artifacts.test.mjs:55: process.env':
    'Passes worker configuration to the witness.',
  'door-7b/door-origin.ts:4: process.env': 'Supplies the configured browser origin.',
  'fixtures/auth.fixture.ts:457: process.env.CI': 'Admin fixture diagnostics.',
  'fixtures/auth.fixture.ts:492: process.env.CI': 'Agent fixture diagnostics.',
  'fixtures/auth.fixture.ts:527: process.env.CI': 'Staff fixture diagnostics.',
  'fixtures/auth.fixture.ts:563: process.env.CI': 'Branch-manager fixture diagnostics.',
  'fixtures/one-door-storage-capability.ts:5: process.env':
    'Reads the storage capability configuration.',
  'gate/catalogue-delivery.ts:11: process.env': 'Selects the document catalogue delivery mode.',
  'gate/catalogue-delivery.ts:64: process.env': 'Checks the trace setting before signed reads.',
  "gate/claim-correspondence-cutover.spec.ts:11: process.env.WP12_1_M5_CUTOVER !== '1'":
    'Opt-in provider cutover proof.',
  'gate/claim-correspondence-inbound.fixture.ts:43: process.env':
    'Checks the disposable provider target.',
  'gate/claim-correspondence-inbound.fixture.ts:46: process.env':
    'Checks the effective restricted database target.',
  "gate/claim-correspondence-inbound.spec.ts:49: process.env.WP12_1_M5_PRECHECK !== '1'":
    'Opt-in provider receipt proof.',
  "gate/claim-correspondence-inbound.spec.ts:188: process.env.WP12_1_M5_PRECHECK !== '1'":
    'Opt-in provider rollback proof.',
  "gate/claim-correspondence-inbound.spec.ts:201: process.env.WP12_1_M5_PRECHECK !== '1'":
    'Opt-in provider expiry proof.',
  'gate/different-email-recovery.fixture.ts:20: process.env':
    'Checks the disposable recovery target.',
  'gate/office-mk-document.fixture.ts:47: process.env':
    'Validates loopback and disposable database configuration.',
  'gate/pilot-day1-notify.spec.ts:16: process.env.PILOT_DB_MUTATION_TESTS':
    'Opt-in direct database notification proof.',
  'gate/pilot-deployment-env.spec.ts:77: process.env':
    'Passes configuration to the isolated startup probe.',
  'gate/test/admin-claim-detail-plans.ts:108: process.env':
    'Passes configuration to the restricted query-plan reader.',
  "gate/test/login-handoff-expiry.ts:24: process.env.CI === 'true'":
    'Validates the disposable CI database URL.',
  "gate/test/login-handoff-expiry.ts:24: process.env.CI === '1'":
    'Accepts the hosted spelling of the CI database flag.',
  'gate/test/login-handoff-isolated-expiry.ts:207: process.env':
    'Selects the isolated expiry fixture.',
  'gate/test/login-handoff-isolated-expiry.ts:224: process.env':
    'Passes fixture configuration to the expiry runner.',
  'live/temp-check-claims.spec.ts:3: process.env.PILOT_STAFF_EMAIL':
    'Opt-in live check requires a staff login.',
  'live/temp-check-claims.spec.ts:3: process.env.RELEASE_GATE_STAFF_EMAIL':
    'Fallback staff login for the live check.',
  'live/temp-check-claims.spec.ts:4: process.env.PILOT_STAFF_PASSWORD':
    'Opt-in live check requires a staff password.',
  'live/temp-check-claims.spec.ts:4: process.env.RELEASE_GATE_STAFF_PASSWORD':
    'Fallback staff password for the live check.',
  'live/temp-check-claims.spec.ts:16: process.env.PILOT_URL':
    'Opt-in live check requires an explicit target.',
  "messaging.spec.ts:16: process.env.RUN_SEEDED_DATA_TESTS === '1'":
    'Opt-in seeded messaging suite.',
  'security/csp-report-only-scripts.spec.ts:31: process.env.CSP_NONCE_MODE':
    'CSP assertions require report-only nonce mode.',
  'security/headers.spec.ts:5: process.env.CSP_NONCE_MODE':
    'Nonce header assertion requires report-only nonce mode.',
  "seeded-data.spec.ts:16: process.env.RUN_SEEDED_DATA_TESTS === '1'": 'Opt-in seeded data suite.',
  'utils/playwright-runtime-url.ts:11: process.env':
    'Supplies the disposable worker database configuration.',
});

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, child => walk(child, visit));
}

function member(node) {
  if (!node) return;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
}

function callName(node) {
  if (ts.isIdentifier(node)) return node.text;
  const key = member(node);
  return key && `${callName(node.expression)}.${key}`;
}

function access(node) {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
}

function envRead(node) {
  if (
    member(node) !== 'env' ||
    !['process', 'globalThis.process'].includes(callName(node.expression))
  ) {
    return;
  }
  let expression = node;
  while (ts.skipOuterExpressions(expression.parent) === node) expression = expression.parent;
  const parent = expression.parent;
  if (access(parent) && parent.expression === expression) {
    const comparison = parent.parent;
    const exact =
      ts.isBinaryExpression(comparison) && /^[!=]==?$/u.test(comparison.operatorToken.getText())
        ? comparison
        : parent;
    return { expression: exact, keys: [member(parent)] };
  }
  if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)) {
    const keys = parent.name.elements.map(element => {
      if (element.dotDotDotToken) return;
      const key = element.propertyName ?? element.name;
      if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) return key.text;
      if (ts.isComputedPropertyName(key) && ts.isStringLiteralLike(key.expression)) {
        return key.expression.text;
      }
    });
    return { expression: parent, keys };
  }
  // A whole-environment read or computed property may include a lane key.
  return { expression: node, keys: [undefined] };
}

function selectionRoots(file) {
  const roots = new Set();
  const registration =
    /^(?:test(?:\.(?:only|skip|fixme|fail))?|(?:test\.)?describe\w*(?:\.\w+)*)$/u;
  function registers(callee) {
    const node = ts.skipOuterExpressions(callee);
    if (ts.isConditionalExpression(node)) {
      const yes = registers(node.whenTrue);
      const no = registers(node.whenFalse);
      if (yes || no) roots.add(node.condition);
      return yes || no;
    }
    return registration.test(callName(node) ?? '') || ['skip', 'fixme'].includes(member(node));
  }
  walk(file, node => {
    if (!ts.isCallExpression(node) || !registers(node.expression)) return;
    const callee = ts.skipOuterExpressions(node.expression);
    const name = callName(callee) ?? '';
    if (/(?:^|\.)describe\w*(?:\.|$)/u.test(name)) {
      for (const arg of node.arguments) {
        if (!ts.isArrowFunction(arg) && !ts.isFunctionExpression(arg)) roots.add(arg);
      }
    } else if (['skip', 'fixme'].includes(member(callee)) && node.arguments.length) {
      roots.add(node.arguments[0]);
    }
    for (let branch = node; branch.parent; branch = branch.parent) {
      const parent = branch.parent;
      if (ts.isIfStatement(parent) && branch !== parent.expression) roots.add(parent.expression);
      if (ts.isConditionalExpression(parent) && branch !== parent.condition)
        roots.add(parent.condition);
    }
  });
  return roots;
}

function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap(element =>
    ts.isBindingElement(element) ? bindingNames(element.name) : []
  );
}

function restrictedReads(file, source) {
  assert.match(file, sources, `Unknown E2E source type: ${file}`);
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  assert.equal(tree.parseDiagnostics.length, 0, `Unparseable E2E source: ${file}`);
  const reads = new Map();
  const declarations = new Map();
  walk(tree, node => {
    const read = envRead(node);
    if (read) reads.set(node, read);
    if (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node) || ts.isParameter(node)) {
      for (const name of node.name ? bindingNames(node.name) : []) {
        const entries = declarations.get(name) ?? [];
        entries.push(node);
        declarations.set(name, entries);
      }
    }
  });

  // Follow same-file names conservatively. This inspects syntax only, including all branches of a helper.
  const visited = new Set();
  function inspect(node) {
    if (visited.has(node)) return;
    visited.add(node);
    if (
      ts.isIdentifier(node) &&
      !(ts.isPropertyAccessExpression(node.parent) && node === node.parent.name)
    ) {
      for (const declaration of declarations.get(node.text) ?? []) inspect(declaration);
    }
    ts.forEachChild(node, inspect);
  }
  for (const condition of selectionRoots(tree)) inspect(condition);

  const restricted = [];
  for (const [node, { expression, keys }] of reads) {
    if (!visited.has(node) && !keys.some(key => key === undefined || laneKey.test(key))) continue;
    const { line } = tree.getLineAndCharacterOfPosition(expression.getStart(tree));
    restricted.push(`${file}:${line + 1}: ${expression.getText(tree)}`);
  }
  return restricted;
}

function assertAllowed(restricted) {
  const used = new Set();
  const rejected = [];
  for (const id of restricted) {
    if (!Object.hasOwn(allow, id) || used.has(id)) rejected.push(id);
    used.add(id);
  }
  assert.equal(
    rejected.length,
    0,
    `E2E environment selection is forbidden:\n${rejected.join('\n')}`
  );
  return used;
}

const read = file =>
  new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(new URL(file, root)));

test('E2E environment reads cannot select tests by runner or lane', () => {
  // Git excludes generated browser auth state and includes new source files before staging.
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'apps/web/e2e/'],
    { cwd: root, encoding: 'utf8' }
  )
    .split('\0')
    .filter(Boolean);
  assert.ok(
    files.some(file => sources.test(file)),
    'Missing E2E sources'
  );
  const restricted = [];
  for (const file of new Set(files)) {
    assert.ok(lstatSync(new URL(file, root)).isFile(), `Unknown E2E file type: ${file}`);
    const relative = path.posix.relative('apps/web/e2e', file);
    if (relative === 'quarantine/baseline.json') {
      JSON.parse(read(file));
    } else if (
      !/^(?:[^/]+\.md|quarantine\/stability\.list\.txt|snapshots\/.+\.png)$/u.test(relative)
    ) {
      restricted.push(...restrictedReads(relative, read(file)));
    }
  }
  assert.deepEqual(
    [...assertAllowed(restricted)].sort(),
    Object.keys(allow).sort(),
    'Stale E2E environment exception'
  );
});

const legal = 'gate/member-legal-acceptance.spec.ts';
const mutations = [
  {
    name: 'an isHosted helper in gate project identity',
    file: 'gate/gate-project-identity.ts',
    before: "  return projectName === 'gate-mk-mk'",
    after:
      "  const isHosted = () => process.env.GITHUB_ACTIONS === 'true';\n  if (isHosted()) return false;\n  return projectName === 'gate-mk-mk'",
    key: /process\.env\.GITHUB_ACTIONS/u,
  },
  {
    name: 'a CI guard around serial suite registration',
    file: 'support/admin-tenant-classification.ts',
    before: '  test.describe.serial(describeName,',
    after: "  if (process.env.CI !== '1') test.describe.serial(describeName,",
    key: /process\.env\.CI/u,
  },
  ...['RUNNER_OS', 'GITHUB_ACTIONS'].map(key => ({
    name: `a ${key} skip in legal acceptance`,
    file: legal,
    before: "testInfo.project.name !== 'gate-mk-mk',",
    after: `testInfo.project.name !== 'gate-mk-mk' || process.env.${key} === '${key === 'RUNNER_OS' ? 'Linux' : 'true'}',`,
    key: new RegExp(`process\\.env\\.${key}`, 'u'),
  })),
];

for (const { name, file, before, after, key } of mutations) {
  test(`E2E environment contract rejects ${name}`, () => {
    const source = read(`apps/web/e2e/${file}`);
    const mutated = source.replace(before, after);
    assert.notEqual(mutated, source);
    assertAllowed(restrictedReads(file, source));
    assert.throws(() => assertAllowed(restrictedReads(file, mutated)), key);
  });
}

test('E2E environment contract rejects bracket reads, destructuring and same-file conditions', () => {
  for (const source of [
    "const flag = process.env['RUNNER_ARCH'];",
    "const { ['PW_EVIDENCE_LANE']: lane } = process.env;",
    'const { OTHER: disabled } = process.env; test.fixme(disabled);',
    'function disabled() { return !!process.env.OTHER; } test.skip(() => disabled());',
    "function disabled() { return !!process.env.OTHER; } if (!disabled()) describe.serial('suite', () => {});",
    "process.env.OTHER ? test('a', () => {}) : test('b', () => {});",
    'test.describe.configure({ retries: Number(process.env.OTHER) });',
  ]) {
    assert.throws(
      () => assertAllowed(restrictedReads('helper.ts', source)),
      /E2E environment selection is forbidden/u
    );
  }
  assert.deepEqual(
    restrictedReads('helper.ts', "const origin = process.env.ORIGIN; test('a', () => origin);"),
    []
  );
});

test('E2E environment contract rejects unknown source types and syntax errors', () => {
  assert.throws(
    () => restrictedReads('helper.unknown', 'test("a", () => {})'),
    /Unknown E2E source type/u
  );
  assert.throws(
    () => restrictedReads('helper.ts', 'test.skip(process.env.CI'),
    /Unparseable E2E source/u
  );
});
