import { relative } from 'node:path';
import { resolver, isLoad, loadSpecifier, selectionProgram, walk } from './selection-program.mjs';
export { walk };
import ts from 'typescript';
import { root } from './observer.mjs';
import { overlaps } from './overlaps.mjs';
import { officeSelection } from './office-selection.mjs';
import { checkCapabilities } from './transactions.mjs';
import { checkPreflightUse, isPreflightDriver } from './preflight.mjs';

// These existing colocated contract helpers have no test directory. A general
// "-support" suffix would also exempt production driver construction.
const contractFixtures = new Set([
  'apps/web/src/actions/leads/pilot-lead-sales.cash-concurrency.contract-test-support.ts',
  'apps/web/src/lib/auth/better-auth-email-otp.contract-test-support.ts',
  'apps/web/src/lib/auth/different-email-recovery-store.contract-test-support.ts',
  'apps/web/src/lib/auth/pilot-identity.contract-test-support.ts',
]);
const fixture = path =>
  contractFixtures.has(path) ||
  /(?:(?:^|\/)(?:test|__tests__|e2e)\/|\.(?:test|fixture|test-support)\.[cm]?[jt]sx?$)/u.test(path);
const kernel = 'packages/database/src/db.ts';
function launch(node, file, errors) {
  const [exe, args, options] = node.arguments ?? [];
  const text = node.getSourceFile().text;
  // Seed provenance reads a revision with a fixed literal command. It never starts Node.
  if (
    exe?.text === '/usr/bin/git' &&
    args?.getText() === "['rev-parse', '--short', 'HEAD']" &&
    node.expression.getText() === 'execFileSync'
  )
    return;
  // This negative child validates its inputs before opening any client.
  if (
    file === 'packages/database/test/legal-acceptance-fixture.test.ts' &&
    args?.elements?.[2]?.text === 'test/legal-acceptance-fixture.test-support.ts' &&
    text.includes('fixture@remote.example.test')
  )
    return;
  const fields = options?.properties ?? [];
  const env = fields.filter(p => p.name?.text === 'env');
  if (
    exe?.getText() !== 'process.execPath' ||
    args?.elements?.[0]?.getText() !== '...proof.args' ||
    args.elements.length !== 4 ||
    args.elements[3].getText() !== 'vehicleChildModule()' ||
    fields.some(
      p => ts.isSpreadAssignment(p) || p.name?.kind === ts.SyntaxKind.ComputedPropertyName
    ) ||
    env.length !== 1 ||
    env[0].initializer?.getText() !== 'proof.env' ||
    !/const proof = childProof\(\s*vehicleChildModule\(\),/u.test(text) ||
    !text.includes('proof.accept(') ||
    /delete\s+proof\.|proof\.\w[\w.]*\s*=(?!=)|Object\.assign\(proof/u.test(text)
  )
    errors.push(file + ' unguarded application child ' + node.expression.getText());
}

export function inspectSelection(files, base = root) {
  const errors = [],
    application = new Set(),
    modules = new Map(),
    resolveLocal = resolver(base);
  const program = selectionProgram(files, base, resolveLocal);
  const checker = program.getTypeChecker();
  const fixtures = [];
  const location = node =>
    relative(base, node.getSourceFile().fileName) +
    ':' +
    (node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1);
  const office = officeSelection(program, base, errors);
  const state = { base, checker, errors, fixtures, location, modules, resolveLocal, office };
  for (const syntax of program.getSourceFiles()) scanSource(syntax, state);
  // Follow imports of executable modules. A dependency used only by a dormant
  // dynamic helper does not by itself turn a direct SQL control into an app.
  for (const entry of files) {
    const seen = new Set();
    function reaches(file, imported) {
      const key = file + '#' + (imported ?? []).join(',');
      if (seen.has(key)) return false;
      seen.add(key);
      const info = modules.get(file);
      if (!info) return false;
      return (
        info.required ||
        info.edges.some(
          ([path, dynamic, owner, names]) =>
            (!dynamic ||
              file === entry ||
              (fixture(file) && (!owner || !imported || imported.includes(owner)))) &&
            reaches(path, names)
        )
      );
    }
    if (reaches(entry) || overlaps[entry]) application.add(entry);
  }
  function loadedModule(call) {
    if (!isLoad(call)) return;
    const spec = loadSpecifier(call, checker);
    if (!spec || !ts.isStringLiteralLike(spec)) return;
    const path = resolveLocal(spec.text, call.getSourceFile().fileName);
    if (path) return program.getSourceFile(path);
  }
  const { denials, controls } = checkCapabilities({
    checker,
    fixtures,
    location,
    errors,
    walk,
    loadedModule,
    base,
  });
  return { errors: [...new Set(errors)], application, denials, controls };
}

function launched(node, names) {
  if (!ts.isNewExpression(node) && !ts.isCallExpression(node)) return false;
  const name = node.expression.name?.text ?? node.expression.text;
  return (
    names.has(name) ||
    ['spawn', 'fork', 'execFile', 'execFileSync', 'execSync', 'spawnSync', 'Worker'].includes(name)
  );
}

const processApi = /^(?:node:)?(?:child_process|worker_threads|cluster)$/u;
function subprocessBindings(syntax, { location, errors }) {
  const launches = new Set();

  for (const decl of syntax.statements) {
    if (ts.isImportDeclaration(decl) && processApi.test(decl.moduleSpecifier.text)) {
      const named = decl.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named) || decl.importClause.name)
        errors.push(location(decl) + ' unclassified subprocess API');
      for (const item of named?.elements ?? []) {
        if (item.isTypeOnly || decl.importClause.isTypeOnly) continue;
        launches.add(item.name.text);
      }
    }
  }
  return launches;
}

function recordImport(node, load, context) {
  const { file, test, seedTls, checker, errors, location } = context;
  const spec = load ? loadSpecifier(node, checker) : node.moduleSpecifier;
  if (load && !spec) errors.push(location(node) + ' unresolved load');
  if (!spec || node.importClause?.isTypeOnly || node.isTypeOnly) return;
  if (!ts.isStringLiteralLike(spec)) {
    if (test && !/^(?:pathToFileURL\(|new URL\()/u.test(spec.getText()))
      errors.push(location(node) + ' unresolved load');
    return;
  }
  if (processApi.test(spec.text) && !ts.isImportDeclaration(node))
    errors.push(location(node) + ' unclassified subprocess API');
  recordLocalEdge(node, load, spec, context);
  if (
    !test &&
    file !== kernel &&
    /^(?:pg|postgres|drizzle-orm\/(?:postgres-js|node-postgres))$/u.test(spec.text) &&
    !seedTls &&
    file !== 'packages/database/src/disposable-client.ts' &&
    !isPreflightDriver(node, context) &&
    !context.office?.allows(file, node)
  )
    errors.push(location(node) + ' alternate application driver ' + spec.text);
}
function recordLocalEdge(node, load, spec, { resolveLocal, syntax, info, base }) {
  const path = resolveLocal(spec.text, syntax.fileName);
  if (path) {
    const fn = ts.findAncestor(node, n => ts.isFunctionDeclaration(n));
    const owner =
      load && fn?.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) && fn.name?.text;
    const imports = node.importClause?.namedBindings?.elements?.map(
      e => (e.propertyName ?? e.name).text
    );
    info.edges.push([relative(base, path), load, owner, imports]);
  }
}

function writeTarget(node) {
  if (ts.isBinaryExpression(node) && ts.isAssignmentOperator(node.operatorToken.kind))
    return node.left;
  if (ts.isDeleteExpression(node)) return node.expression;
}

function checkMutation(node, call, { file, seedTls, location, errors }) {
  if (seedTls || file === kernel || file.endsWith('/pool-proof.fixture.ts')) return;
  const write = writeTarget(node);
  if (write && /(?:queryClient(?:Admin|Rls)|options[.[]['"]?max)/u.test(write.getText()))
    errors.push(location(node) + ' unregistered pool mutation');
  if (
    call &&
    ['Object.defineProperty', 'Object.assign', 'Reflect.set', 'Reflect.defineProperty'].includes(
      node.expression.getText()
    ) &&
    /queryClient(?:Admin|Rls)|\.options\b/u.test(node.getText())
  )
    errors.push(location(node) + ' unclassified client override');
}

function checkOverlap(node, { file, location, errors }) {
  const [id, size] = node.arguments;
  const allowed = overlaps[file];
  if (
    !allowed ||
    !id ||
    !ts.isStringLiteral(id) ||
    !size ||
    !ts.isNumericLiteral(size) ||
    id.text !== allowed[0] ||
    Number(size.text) !== allowed[1] ||
    node.arguments.length !== 2
  )
    errors.push(location(node) + ' wrong overlap declaration');
}

function scanSource(syntax, state) {
  const { base, errors, fixtures, location, modules } = state;
  const file = relative(base, syntax.fileName);
  if (
    file.startsWith('..') ||
    syntax.isDeclarationFile ||
    file.includes('node_modules/') ||
    file.startsWith('scripts/ci/pool-proof/')
  )
    return;
  const test = fixture(file);
  // This seed-only installer requires TLS and a CA. It cannot run on a disposable test URL.
  const seedTls = file === 'packages/database/src/seed-target-tls.ts';
  const legalSeed =
    file === 'apps/web/e2e/fixtures/legal-acceptance.fixture.ts' &&
    syntax.text.includes(
      "const runner = join(databaseRoot, 'test/legal-acceptance-fixture.test-support.ts');"
    ) &&
    syntax.text.includes(
      "run(process.execPath, ['--import', 'tsx', runner, mode, JSON.stringify(members)]"
    );
  const info = { edges: [], required: file === kernel };
  modules.set(file, info);
  if (test) fixtures.push(syntax);
  let declarations = 0;
  const launches = subprocessBindings(syntax, state);
  const context = { ...state, syntax, file, info, test, seedTls };
  walk(syntax, node => {
    const call = ts.isCallExpression(node);
    const load = isLoad(node);
    const name = call ? (node.expression.name?.text ?? node.expression.text) : null;
    recordImport(node, load, context);
    checkPreflightUse(node, context);
    if (test && call && name === 'injectClients') info.required = true;
    if (launched(node, launches)) launch(node, file, errors);
    if (
      ts.isIdentifier(node) &&
      launches.has(node.text) &&
      !(legalSeed && node.parent.getText() === 'promisify(execFile)') &&
      !ts.isImportSpecifier(node.parent) &&
      !(ts.isCallExpression(node.parent) && node.parent.expression === node)
    )
      errors.push(location(node) + ' unclassified subprocess reference');
    if (
      call &&
      name === 'overlap' &&
      syntax.text.includes('pool-proof.fixture') &&
      node.expression.getText() === 'overlap'
    ) {
      declarations++;
      checkOverlap(node, context);
    }
    checkMutation(node, call, context);
  });
  if (declarations !== (overlaps[file] ? 1 : 0))
    errors.push(file + ' missing, duplicate or stale overlap declaration');
}
