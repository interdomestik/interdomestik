import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
const source = filename => readFileSync(filename, 'utf8');
export function resolver(base) {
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
export function isLoad(node) {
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

export function loadSpecifier(node, checker) {
  const arg = node.arguments[0];
  if (!arg) return;
  if (ts.isIdentifier(arg)) {
    const binding = checker.getSymbolAtLocation(arg)?.valueDeclaration;
    if (binding && ts.isVariableDeclaration(binding)) {
      const constFlag = binding.parent.flags & ts.NodeFlags.Const;
      if (constFlag !== 0) return binding.initializer ?? arg;
    }
  }
  if (ts.isCallExpression(arg) && arg.expression.getText() === 'entry')
    return arg.arguments[0] ?? arg;
  return arg;
}

export function selectionProgram(files, base, resolveLocal) {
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
