import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { root } from './observer.mjs';
import { overlaps } from './overlaps.mjs';
import { checkCapabilities } from './transactions.mjs';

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
const source = filename => readFileSync(filename, 'utf8');
function resolver(base) {
  const manifests = new Map();
  return (name, parent) => {
    let path;
    if (name.startsWith('.')) path = resolve(dirname(parent), name);
    else if (name.startsWith('@/')) path = join(base, 'apps/web/src', name.slice(2));
    else if (name.startsWith('@interdomestik/')) {
      const [, pkg, ...tail] = name.split('/');
      const folder = join(base, 'packages', pkg);
      if (!existsSync(join(folder, 'package.json'))) return;
      if (!manifests.has(pkg)) manifests.set(pkg, JSON.parse(source(join(folder, 'package.json'))));
      const manifest = manifests.get(pkg);
      const key = tail.length ? './' + tail.join('/') : '.';
      const entry = manifest.exports?.[key];
      const file =
        (typeof entry === 'string' ? entry : (entry?.import ?? entry?.default)) ??
        (tail.length ? 'src/' + tail.join('/') : (manifest.main ?? 'src/index.ts'));
      path = join(folder, file);
    } else return;
    path = path.replace(/\.js$/u, '');
    return [
      path,
      ...['.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'].map(s => path + s),
    ].find(candidate => existsSync(candidate) && statSync(candidate).isFile());
  };
}

export function walk(node, visit) {
  if (ts.isTypeNode(node)) return;
  visit(node);
  ts.forEachChild(node, child => walk(child, visit));
}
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
    /delete\s+proof\.|proof\.\w+[\w.]*\s*=(?!=)|Object\.assign\(proof/u.test(text)
  )
    errors.push(file + ' unguarded application child ' + node.expression.getText());
}

function isLoad(node) {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  return (
    callee.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(callee) && callee.text === 'require') ||
    (ts.isPropertyAccessExpression(callee) &&
      callee.expression.getText() === 'module' &&
      callee.name.text === 'require') ||
    (ts.isCallExpression(callee) &&
      (callee.expression.name ?? callee.expression).text === 'createRequire')
  );
}

function loadSpecifier(node, checker) {
  const arg = node.arguments[0];
  if (!arg) return;
  if (ts.isIdentifier(arg)) {
    const binding = checker.getSymbolAtLocation(arg)?.valueDeclaration;
    if (binding && ts.isVariableDeclaration(binding) && binding.parent.flags & ts.NodeFlags.Const)
      return binding.initializer ?? arg;
  }
  if (ts.isCallExpression(arg) && arg.expression.getText() === 'entry')
    return arg.arguments[0] ?? arg;
  return arg;
}

function selectionProgram(files, base, resolveLocal) {
  const options = {
    target: ts.ScriptTarget.Latest,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts'],
    types: [],
    allowJs: true,
  };
  const host = ts.createCompilerHost(options, true);
  const cache = ts.createModuleResolutionCache(base, host.getCanonicalFileName, options);
  host.resolveModuleNames = (names, parent) =>
    names.map(name => {
      // Keep Parameters<...>, driver base classes and SQL interfaces intact
      // without pulling the web framework into the proof.
      if (
        /^(?:drizzle-orm(?:\/|$)|postgres$)/u.test(name) ||
        (name.startsWith('.') && parent.includes('/node_modules/'))
      )
        return ts.resolveModuleName(name, parent, options, host, cache).resolvedModule;
      const resolvedFileName = resolveLocal(name, parent);
      return resolvedFileName
        ? { resolvedFileName, extension: resolvedFileName.endsWith('tsx') ? '.tsx' : '.ts' }
        : undefined;
    });
  const roots = new Set(files.map(file => join(base, file)));
  const scanned = new Set();
  // TypeScript does not add bare require() edges in .ts files to its program.
  let program;
  for (;;) {
    program = ts.createProgram([...roots], options, host, program);
    const count = roots.size;
    for (const file of program.getSourceFiles()) {
      if (file.isDeclarationFile || scanned.has(file.fileName)) continue;
      scanned.add(file.fileName);
      if (!/require|createRequire|import\s*\(/u.test(file.text)) continue;
      walk(file, node => {
        if (!isLoad(node)) return;
        const spec = loadSpecifier(node, program.getTypeChecker());
        if (!spec || !ts.isStringLiteralLike(spec)) return;
        const path = resolveLocal(spec.text, file.fileName);
        if (path && !program.getSourceFile(path)) roots.add(path);
      });
    }
    if (roots.size === count) return program;
  }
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
  for (const syntax of program.getSourceFiles()) {
    const file = relative(base, syntax.fileName);
    if (
      file.startsWith('..') ||
      syntax.isDeclarationFile ||
      file.includes('node_modules/') ||
      file.startsWith('scripts/ci/pool-proof/')
    )
      continue;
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
    const launches = new Set();
    const processApi = /^(?:node:)?(?:child_process|worker_threads|cluster)$/u;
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
    walk(syntax, node => {
      const call = ts.isCallExpression(node);
      const load = isLoad(node);
      const name = call ? (node.expression.name?.text ?? node.expression.text) : null;
      const spec = load ? loadSpecifier(node, checker) : node.moduleSpecifier;
      if (load && !spec) errors.push(location(node) + ' unresolved load');
      if (spec && !node.importClause?.isTypeOnly && !node.isTypeOnly) {
        if (!ts.isStringLiteralLike(spec)) {
          if (test && !/^(?:pathToFileURL\(|new URL\()/u.test(spec.getText()))
            errors.push(location(node) + ' unresolved load');
        } else {
          if (processApi.test(spec.text) && !ts.isImportDeclaration(node))
            errors.push(location(node) + ' unclassified subprocess API');
          const path = resolveLocal(spec.text, syntax.fileName);
          if (path) {
            const fn = ts.findAncestor(node, n => ts.isFunctionDeclaration(n));
            const owner =
              load &&
              fn?.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) &&
              fn.name?.text;
            const imports = node.importClause?.namedBindings?.elements?.map(
              e => (e.propertyName ?? e.name).text
            );
            info.edges.push([relative(base, path), load, owner, imports]);
          }
          if (
            !test &&
            file !== kernel &&
            /^(?:pg|postgres|drizzle-orm\/(?:postgres-js|node-postgres))$/u.test(spec.text) &&
            !seedTls &&
            file !== 'packages/database/src/disposable-client.ts' &&
            !node.importClause?.isTypeOnly
          )
            errors.push(location(node) + ' alternate application driver ' + spec.text);
        }
      }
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
      const write =
        ts.isBinaryExpression(node) && ts.isAssignmentOperator(node.operatorToken.kind)
          ? node.left
          : ts.isDeleteExpression(node)
            ? node.expression
            : null;
      if (
        write &&
        /(?:queryClient(?:Admin|Rls)|options[.[]['"]?max)/u.test(write.getText()) &&
        !seedTls &&
        file !== kernel &&
        !file.endsWith('/pool-proof.fixture.ts')
      )
        errors.push(location(node) + ' unregistered pool mutation');
      if (
        call &&
        [
          'Object.defineProperty',
          'Object.assign',
          'Reflect.set',
          'Reflect.defineProperty',
        ].includes(node.expression.getText()) &&
        /queryClient(?:Admin|Rls)|\.options\b/u.test(node.getText()) &&
        !seedTls &&
        file !== kernel &&
        !file.endsWith('/pool-proof.fixture.ts')
      )
        errors.push(location(node) + ' unclassified client override');
    });
    if (declarations !== (overlaps[file] ? 1 : 0))
      errors.push(file + ' missing, duplicate or stale overlap declaration');
  }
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
