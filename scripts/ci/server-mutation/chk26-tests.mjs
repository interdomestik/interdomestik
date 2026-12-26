// CHK-26 denied tests (design §6.2, r4 B3, r5 B3): a non-skipped test in a CI lane calls that
// exported method, asserts the denial status, and asserts zero calls on the mock of that effect.
import ts from 'typescript';

import { importsOf, resolveModule, textOf } from './ast.mjs';
import {
  mocksAuthenticator,
  mocksLibrary,
  resolvedSpecifier,
  returnedObject,
  testSources,
} from './chk26-mocks.mjs';

const LANE_RE = /^apps\/web\/src\/.*\.test\.tsx?$/u; // apps/web vitest include: src/**/*.test.{ts,tsx}
const DENIAL_STATUSES = new Set(['401', '403', '404']);
const TEST_CALLEES = new Set(['it', 'test']);
const SUITE = 'describe';

const isTitle = (node, title) =>
  node &&
  (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
  node.text === title;

export function findTest(sf, title) {
  let hit = null;
  sf.forEachChild(function visit(node) {
    if (
      !hit &&
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      TEST_CALLEES.has(node.expression.text)
    )
      if (isTitle(node.arguments[0], title)) hit = node;
    node.forEachChild(visit);
  });
  return hit;
}

// Every enclosing suite must be a plain `describe(...)`: no skipped, pending, conditional or exclusive
// chain (`.skip`, the pending-test modifier, `.skipIf`, `.only`).
function suitesPlain(test) {
  for (let node = test.parent; node; node = node.parent) {
    if (!ts.isCallExpression(node)) continue;
    const callee = node.expression;
    const root =
      ts.isPropertyAccessExpression(callee) || ts.isCallExpression(callee) ? textOf(callee) : null;
    if (root?.startsWith(`${SUITE}.`) || root?.startsWith(`${SUITE}(`)) return false;
  }
  return true;
}

// Texts the factory of one `vi.mock(...)` call gives the effect's export, if it mocks its module.
function mockFactoryTexts(root, testPath, node, effect) {
  const [spec, factory] = node.arguments;
  if (!spec || !ts.isStringLiteral(spec) || !factory) return [];
  if (resolvedSpecifier(root, testPath, spec.text) !== effect.module) return [];
  const texts = [];
  for (const property of returnedObject(factory)?.properties ?? []) {
    if (ts.isPropertyAssignment(property) && property.name.getText() === effect.imported)
      texts.push(textOf(property.initializer));
    if (ts.isShorthandPropertyAssignment(property) && property.name.text === effect.imported)
      texts.push(property.name.text);
  }
  return texts;
}

// The texts that denote the effect's mock in the test file.
function effectMockTexts(root, sf, testPath, effect) {
  const out = new Set();
  sf.forEachChild(function visit(node) {
    if (ts.isCallExpression(node) && textOf(node.expression) === 'vi.mock')
      for (const text of mockFactoryTexts(root, testPath, node, effect)) out.add(text);
    node.forEachChild(visit);
  });
  for (const [local, imported] of importsOf(sf))
    if (
      imported.imported === effect.imported &&
      resolvedSpecifier(root, testPath, imported.specifier) === effect.module
    )
      out.add(local);
  return out;
}

function expectations(body) {
  const out = [];
  body.forEachChild(function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      let receiver = node.expression.expression;
      const negated = ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'not';
      if (negated) receiver = receiver.expression;
      const rejects = ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'rejects';
      if (rejects) receiver = receiver.expression;
      if (ts.isCallExpression(receiver) && textOf(receiver.expression) === 'expect')
        out.push({
          subject: textOf(receiver.arguments[0] ?? receiver),
          matcher: node.expression.name.text,
          node: receiver.arguments[0],
          negated,
          rejects,
          args: node.arguments.map(textOf),
        });
    }
    node.forEachChild(visit);
  });
  return out;
}

// A status assertion on the response of the invoked method: `res.status` where `res` is bound to a
// call of it, or `(await METHOD(...)).status`.
const assertsStatus = (list, allowed, subjects) =>
  list.some(
    e =>
      !e.negated &&
      !e.rejects &&
      ['toBe', 'toEqual', 'toStrictEqual'].includes(e.matcher) &&
      allowed.has(e.args[0] ?? '') &&
      subjects(e.subject)
  );

function methodResponses(body, local) {
  const names = new Set();
  const inline = new Set();
  body.forEachChild(function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === local
    ) {
      let outer = node;
      while (ts.isAwaitExpression(outer.parent) || ts.isParenthesizedExpression(outer.parent))
        outer = outer.parent;
      if (ts.isVariableDeclaration(outer.parent) && ts.isIdentifier(outer.parent.name))
        names.add(`${outer.parent.name.text}.status`);
      if (ts.isPropertyAccessExpression(outer.parent) && outer.parent.name.text === 'status')
        inline.add(textOf(outer.parent));
    }
    node.forEachChild(visit);
  });
  return subject => names.has(subject) || inline.has(subject);
}

// Next's `notFound()` and its siblings refuse by throwing: the method's own call rejects with it.
const REFUSAL_ERRORS = new Set(
  [...DENIAL_STATUSES].map(status => `'NEXT_HTTP_ERROR_FALLBACK;${status}'`)
);
const rejectsWithRefusal = (list, local) =>
  list.some(
    e =>
      e.rejects &&
      !e.negated &&
      e.matcher === 'toThrow' &&
      REFUSAL_ERRORS.has(e.args[0]) &&
      ts.isCallExpression(e.node) &&
      textOf(e.node.expression) === local
  );

const CALLED = new Set([
  'toHaveBeenCalled',
  'toHaveBeenCalledOnce',
  'toHaveBeenCalledWith',
  'toHaveBeenCalledExactlyOnceWith',
]);
const assertsCall = (list, mocks) =>
  list.some(e => mocks.has(e.subject) && !e.negated && !e.rejects && CALLED.has(e.matcher));

const assertsZeroCalls = (list, mocks) =>
  list.some(
    e =>
      mocks.has(e.subject) &&
      ((e.negated && e.matcher === 'toHaveBeenCalled' && e.args.length === 0) ||
        (!e.negated && e.matcher === 'toHaveBeenCalledTimes' && e.args[0] === '0'))
  );

// The body of the denied test and its local name of the method, or the problem that stops the proof.
function deniedTestBody({ root, entry, parse }) {
  const { path: testPath, title } = entry.deniedTest;
  if (!LANE_RE.test(testPath)) return { problem: 'denied test is not in a CI test lane' };
  const sf = parse(testPath);
  if (!sf) return { problem: 'denied test file does not exist' };
  const test = findTest(sf, title);
  if (!test) return { problem: 'denied test title not found (or skipped)' };
  if (!suitesPlain(test)) return { problem: 'denied test sits in a skipped or filtered suite' };
  const body = test.arguments[1];
  if (!body) return { problem: 'denied test has no body' };
  const local = [...importsOf(sf)].find(
    ([, imported]) =>
      imported.imported === entry.method &&
      resolveModule(root, testPath, imported.specifier) === entry.module
  )?.[0];
  if (!local) return { problem: 'denied test does not import that method from the route module' };
  if (!callsName(body, local)) return { problem: 'denied test does not call that method' };
  return { problem: null, testPath, sf, body, local };
}

function callsName(body, local) {
  let calls = false;
  body.forEachChild(function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === local
    )
      calls = true;
    node.forEachChild(visit);
  });
  return calls;
}

// Problem text, or null when the status assertions show the refusal of a route that is not closed by 410.
function refusalProblem({ root, sf, testPath, entry, authenticator, list, local, responses }) {
  if (entry.authentication === 'closed-switch')
    return assertsStatus(list, new Set(['503']), responses) ? null : 'no 503 assertion';
  if (assertsStatus(list, DENIAL_STATUSES, responses) || rejectsWithRefusal(list, local))
    return null;
  // A public token route may answer 400 alike for unknown and malformed tokens. That proves the
  // denial only when the test also shows that the token reached the authenticator.
  const reached =
    entry.authentication === 'token' &&
    authenticator &&
    assertsCall(list, effectMockTexts(root, sf, testPath, authenticator));
  if (!reached || !assertsStatus(list, new Set(['400']), responses))
    return "no 401/403/404 status assertion on that method's response";
  return null;
}

// Problem text, or null when the denied test proves the denial for this method and effect.
export function deniedTestProblem({ root, entry, parse, effect, authenticator, library }) {
  const { problem, testPath, sf, body, local } = deniedTestBody({ root, entry, parse });
  if (problem) return problem;
  const list = expectations(body);
  const responses = methodResponses(body, local);
  if (entry.authentication === 'closed-410')
    return assertsStatus(list, new Set(['410']), responses) ? null : 'no 410 assertion';
  const { sources, missing, several } = testSources({ root, sf, testPath, parse });
  if (missing) return `denied test or its helper imports a file that is not found: ${missing}`;
  if (several)
    return `denied test or its helper imports a name that fits several files: ${several}`;
  if (authenticator && mocksAuthenticator({ root, authenticator, sources }))
    return 'denied test replaces the authenticator';
  if (library && mocksLibrary({ library, sources }))
    return 'denied test replaces the library authenticator';
  const refusal = refusalProblem({
    root,
    sf,
    testPath,
    entry,
    authenticator,
    list,
    local,
    responses,
  });
  if (refusal) return refusal;
  if (!effect) return 'effect import not resolvable';
  return assertsZeroCalls(list, effectMockTexts(root, sf, testPath, effect))
    ? null
    : 'no zero-call assertion on the effect mock';
}
