import ts from 'typescript';
import {
  isUseClientModule,
  isUseServerModule,
} from '../../../../../scripts/ci/server-mutation/ast.mjs';
import {
  callableDeclaration,
  constDeclaration,
  descendants,
  isValueUse,
} from './member-acceptance-ast.test-support';
import { unproven } from './member-acceptance-module-uses.test-support';
import { importBinding, type SourceProgram } from './member-acceptance-program.test-support';
import { directCall, isComponentTag } from './member-acceptance-reader-uses.test-support';

function enclosingBinding(fn: ts.SignatureDeclaration) {
  if (ts.isFunctionDeclaration(fn)) return fn;
  if (ts.isFunctionExpression(fn) || ts.isArrowFunction(fn)) {
    const decl = constDeclaration(fn.parent);
    if (decl?.initializer === fn) return decl;
  }
}

function stringKey(node: ts.Node) {
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression;
  }
}

function namedUse(sources: SourceProgram, node: ts.Node) {
  const key = stringKey(node);
  if (key) return sources.symbolAt(key);
  if (ts.isIdentifier(node) && isValueUse(node)) return sources.symbolAt(node);
  if (ts.isPropertyAccessExpression(node)) return sources.symbolAt(node.name);
}

// This wrapper awaits its inline work inside the action span with response capture disabled.
function isTracingCallback(sources: SourceProgram, fn: ts.SignatureDeclaration) {
  const call = fn.parent;
  if (!ts.isCallExpression(call) || call.arguments[2] !== fn || call.questionDotToken) return false;
  const callee = call.expression;
  if (
    !ts.isPropertyAccessExpression(callee) ||
    callee.questionDotToken ||
    callee.name.text !== 'withServerActionInstrumentation'
  )
    return false;
  const binding = importBinding(sources.symbolAt(callee.expression));
  const options = call.arguments[1];
  return (
    binding?.imported === '*' &&
    ts.isStringLiteral(binding.specifier) &&
    binding.specifier.text === '@sentry/nextjs' &&
    ts.isObjectLiteralExpression(options) &&
    options.properties.length === 1 &&
    options.properties.some(
      prop =>
        ts.isPropertyAssignment(prop) &&
        ts.isIdentifier(prop.name) &&
        prop.name.text === 'recordResponse' &&
        prop.initializer.kind === ts.SyntaxKind.FalseKeyword
    )
  );
}

// Index identifiers and property names by their text. Asking the checker about every one of them
// type-checks the whole repository, so only the names that can refer to a queried binding are asked.
// namedUse still decides which of those are value uses. A file with a form that this index cannot
// read is not indexed by name: the checker is asked about every one of its names.
export function indexNames(sources: SourceProgram, files: Iterable<string>) {
  const nodes = new Map<string, ts.Expression[]>();
  const renames = new Map<string, Set<string>>();
  const unread: ts.Expression[] = [];
  const unreadFiles: string[] = [];

  function addRename(from: string, to: string) {
    renames.set(from, (renames.get(from) ?? new Set()).add(to));
  }

  for (const file of files) {
    const all = descendants(sources.parse(file));
    const forms = all.map(renamed);
    for (const form of forms) if (Array.isArray(form)) addRename(...form);
    // JavaScript can import and export through plain expressions.
    const isUnread = /\.[cm]?jsx?$/u.test(file) || forms.includes('unread');
    if (isUnread) unreadFiles.push(file);
    for (const node of all) {
      const name = usedName(node);
      if (name === undefined) continue;
      if (isUnread) unread.push(node as ts.Expression);
      else {
        const found = nodes.get(name) ?? [];
        found.push(node as ts.Expression);
        nodes.set(name, found);
      }
    }
  }
  // Other files import from an unread file by its exported names, so take those from the checker.
  for (const symbol of unreadFiles.flatMap(file => sources.exportsOf(file))) {
    const decl = sources.refOf(symbol)?.decl;
    const name = decl && declaredName(decl);
    if (name !== undefined) addRename(name, symbol.name);
  }
  // Every query needs these, so the checker is asked about them once.
  let unreadByDecl: Map<ts.Node, ts.Expression[]> | undefined;
  function unreadUses(decl: ts.Node) {
    if (!unreadByDecl) {
      unreadByDecl = new Map();
      for (const node of unread) {
        const target = sources.refOf(namedUse(sources, node))?.decl;
        if (!target) continue;
        const found = unreadByDecl.get(target) ?? [];
        found.push(node);
        unreadByDecl.set(target, found);
      }
    }
    return unreadByDecl.get(decl) ?? [];
  }
  return { nodes, renames, unread, unreadUses };
}

function usedName(node: ts.Node) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return stringKey(node)?.text;
}

// The name itself, not its source text, which keeps a Unicode escape.
function declaredName(node: ts.Node) {
  if (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) {
    if (node.name && ts.isIdentifier(node.name)) return node.name.text;
  }
}

function nameText(node: ts.Node) {
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node.text;
}

type Renamed = [from: string, to: string] | 'unread' | undefined;

const readForms = new Set([
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.ImportClause,
  ts.SyntaxKind.NamedImports,
  ts.SyntaxKind.NamespaceImport,
  ts.SyntaxKind.ImportSpecifier,
  ts.SyntaxKind.ImportEqualsDeclaration,
  ts.SyntaxKind.ExternalModuleReference,
  ts.SyntaxKind.ImportAttributes,
  ts.SyntaxKind.ImportAttribute,
  ts.SyntaxKind.ImportType,
  ts.SyntaxKind.ExportDeclaration,
  ts.SyntaxKind.NamedExports,
  ts.SyntaxKind.NamespaceExport,
  ts.SyntaxKind.ExportSpecifier,
  ts.SyntaxKind.ExportAssignment,
  ts.SyntaxKind.ObjectBindingPattern,
  ts.SyntaxKind.ArrayBindingPattern,
  ts.SyntaxKind.BindingElement,
]);

function specifierRename({ propertyName, name }: ts.ImportOrExportSpecifier): Renamed {
  if (!propertyName) return;
  const from = nameText(propertyName);
  const to = nameText(name);
  return from === undefined || to === undefined ? 'unread' : [from, to];
}

function keyText(key: ts.PropertyName) {
  if (!ts.isComputedPropertyName(key)) return nameText(key);
  if (ts.isStringLiteralLike(key.expression)) return key.expression.text;
}

function bindingRename({ propertyName, name }: ts.BindingElement): Renamed {
  // A nested pattern binds no name of its own here.
  if (!propertyName || !ts.isIdentifier(name) || ts.isNumericLiteral(propertyName)) return;
  const from = keyText(propertyName);
  return from === undefined ? 'unread' : [from, name.text];
}

function importEqualsRename(node: ts.ImportEqualsDeclaration): Renamed {
  const target = node.moduleReference;
  if (ts.isExternalModuleReference(target)) return ['default', node.name.text];
  return [ts.isQualifiedName(target) ? target.right.text : target.text, node.name.text];
}

function exportAssignmentRename({ expression }: ts.ExportAssignment): Renamed {
  if (ts.isIdentifier(expression)) return [expression.text, 'default'];
  if (ts.isPropertyAccessExpression(expression)) return [expression.name.text, 'default'];
}

// Every syntax that lets a declaration be used under another name, as [old name, new name].
function renamed(node: ts.Node): Renamed {
  if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) return specifierRename(node);
  if (ts.isBindingElement(node)) return bindingRename(node);
  if (ts.isImportClause(node)) return node.name && ['default', node.name.text];
  if (ts.isImportEqualsDeclaration(node)) return importEqualsRename(node);
  if (ts.isExportAssignment(node)) return exportAssignmentRename(node);
  if (readForms.has(node.kind)) return;
  // Any other import, export or binding syntax is one this index does not understand.
  const kind = ts.SyntaxKind[node.kind];
  if (/Import|Export|Binding|Specifier|ModuleReference/u.test(kind) && !kind.endsWith('Keyword')) {
    return 'unread';
  }
}

function possibleNames(index: ReturnType<typeof indexNames>, binding: ts.Node) {
  const names = new Set<string>();
  const declared = declaredName(binding);
  if (declared !== undefined) names.add(declared);
  if (
    (ts.isFunctionDeclaration(binding) || ts.isVariableDeclaration(binding)) &&
    ts.getCombinedModifierFlags(binding) & ts.ModifierFlags.Default
  ) {
    names.add('default');
  }
  for (const name of names) {
    for (const next of index.renames.get(name) ?? []) names.add(next);
  }
  return names;
}

function callableUses(
  sources: SourceProgram,
  index: ReturnType<typeof indexNames>,
  binding: ts.Node
) {
  if (!callableDeclaration(binding)) return [];
  const named = [...possibleNames(index, binding)].flatMap(name =>
    (index.nodes.get(name) ?? []).filter(
      node => sources.refOf(namedUse(sources, node))?.decl === binding
    )
  );
  return [...named, ...index.unreadUses(binding)];
}

export function createReaderContext(sources: SourceProgram, files: () => Iterable<string>) {
  let index: ReturnType<typeof indexNames> | undefined;

  function directCallers(binding: ts.Node) {
    const source = binding.getSourceFile();
    const isServerAction =
      isUseServerModule(source) &&
      sources
        .exportsOf(sources.fileOf(binding))
        .some(symbol => sources.refOf(symbol)?.decl === binding);
    index ??= indexNames(sources, files());
    return callableUses(sources, index, binding).flatMap(reference => {
      if (isComponentTag(reference)) return [];
      const call = directCall(reference);
      if (!call) {
        unproven(
          sources.fileOf(reference),
          reference,
          'indirect use of a function containing a reader call'
        );
      }
      // A client call to an exported server action starts a separate server request.
      return isServerAction && isUseClientModule(reference.getSourceFile()) ? [] : [call];
    });
  }

  return function assertReaderContext(
    call: ts.CallExpression,
    permitsTransaction: (fn: ts.SignatureDeclaration, use: ts.CallExpression) => boolean
  ) {
    const queue = new Set<ts.CallExpression>([call]);
    const seen = new Set<ts.SignatureDeclaration>();
    for (const use of queue) {
      for (let node: ts.Node | undefined = use.parent; node; node = node.parent) {
        if (!ts.isFunctionLike(node) || seen.has(node)) continue;
        seen.add(node);
        if (permitsTransaction(node, use) || isTracingCallback(sources, node)) continue;
        const binding = enclosingBinding(node);
        if (!binding) unproven(sources.fileOf(node), node, 'callback containing a reader call');
        for (const caller of directCallers(binding)) queue.add(caller);
      }
    }
  };
}
