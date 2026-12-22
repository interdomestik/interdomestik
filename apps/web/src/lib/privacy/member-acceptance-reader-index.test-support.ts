import ts from 'typescript';
import { callableDeclaration, descendants, isValueUse } from './member-acceptance-ast.test-support';
import type { SourceProgram } from './member-acceptance-program.test-support';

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

// Index identifiers and property names by their text. Asking the checker about every one of them
// type-checks the whole repository, so only the names that can refer to a queried binding are asked.
// namedUse still decides which of those are value uses. A file with a form that this index cannot
// read is not indexed by name: the checker is asked about every one of its names.
function addRename(renames: Map<string, Set<string>>, from: string, to: string) {
  renames.set(from, (renames.get(from) ?? new Set()).add(to));
}

function addNode<Key>(map: Map<Key, ts.Expression[]>, key: Key, node: ts.Node) {
  const found = map.get(key) ?? [];
  found.push(node as ts.Expression);
  map.set(key, found);
}

// Returns whether the file has to be left to the checker.
function readRenames(file: string, all: ts.Node[], renames: Map<string, Set<string>>) {
  const forms = all.map(renamed);
  for (const form of forms) if (Array.isArray(form)) addRename(renames, ...form);
  // JavaScript can import and export through plain expressions.
  return /\.[cm]?jsx?$/u.test(file) || forms.includes('unread');
}

// Other files import from an unread file by its exported names, so take those from the checker.
function addExportedNames(sources: SourceProgram, file: string, renames: Map<string, Set<string>>) {
  for (const symbol of sources.exportsOf(file)) {
    const decl = sources.refOf(symbol)?.decl;
    const name = decl && declaredName(decl);
    if (name !== undefined) addRename(renames, name, symbol.name);
  }
}

// Every query needs the unread names, so the checker is asked about them once.
function createUnreadUses(sources: SourceProgram, unread: ts.Expression[]) {
  let byDecl: Map<ts.Node, ts.Expression[]> | undefined;
  function group() {
    const grouped = new Map<ts.Node, ts.Expression[]>();
    for (const node of unread) {
      const target = sources.refOf(namedUse(sources, node))?.decl;
      if (target) addNode(grouped, target, node);
    }
    return grouped;
  }
  return (decl: ts.Node) => {
    byDecl ??= group();
    return byDecl.get(decl) ?? [];
  };
}

export function indexNames(sources: SourceProgram, files: Iterable<string>) {
  const nodes = new Map<string, ts.Expression[]>();
  const renames = new Map<string, Set<string>>();
  const unread: ts.Expression[] = [];
  const unreadFiles: string[] = [];
  for (const file of files) {
    const all = descendants(sources.parse(file));
    const isUnread = readRenames(file, all, renames);
    if (isUnread) unreadFiles.push(file);
    for (const node of all) {
      const name = usedName(node);
      if (name === undefined) continue;
      if (isUnread) unread.push(node as ts.Expression);
      else addNode(nodes, name, node);
    }
  }
  for (const file of unreadFiles) addExportedNames(sources, file, renames);
  return { nodes, renames, unread, unreadUses: createUnreadUses(sources, unread) };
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
  // Only a function declaration can carry `default`; a variable statement cannot.
  if (
    ts.isFunctionDeclaration(binding) &&
    binding.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DefaultKeyword)
  ) {
    names.add('default');
  }
  for (const name of names) {
    for (const next of index.renames.get(name) ?? []) names.add(next);
  }
  return names;
}

export function callableUses(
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
