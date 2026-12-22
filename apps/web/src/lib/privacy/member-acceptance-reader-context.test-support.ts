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

function namedUse(sources: SourceProgram, node: ts.Node) {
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
// namedUse still decides which of those are value uses.
function indexNames(sources: SourceProgram, files: Iterable<string>) {
  const nodes = new Map<string, ts.Expression[]>();
  const renames = new Map<string, Set<string>>();
  for (const file of files) {
    for (const node of descendants(sources.parse(file))) {
      const name = usedName(node);
      if (name !== undefined) {
        const found = nodes.get(name) ?? [];
        found.push(node as ts.Expression);
        nodes.set(name, found);
      }
      const [from, to] = renamed(node) ?? [];
      if (from !== undefined && to !== undefined) {
        renames.set(from, (renames.get(from) ?? new Set()).add(to));
      }
    }
  }
  return { nodes, renames };
}

function usedName(node: ts.Node) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
}

// Every syntax that lets a declaration be used under another name, as [old name, new name].
function renamed(node: ts.Node): [string, string] | undefined {
  if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node) || ts.isBindingElement(node)) {
    const { propertyName, name } = node;
    if (propertyName && !ts.isComputedPropertyName(propertyName) && ts.isIdentifier(name)) {
      return [propertyName.text, name.text];
    }
  }
  if (ts.isImportClause(node) && node.name) return ['default', node.name.text];
  if (ts.isImportEqualsDeclaration(node)) {
    const target = node.moduleReference;
    if (ts.isExternalModuleReference(target)) return ['default', node.name.text];
    return [ts.isQualifiedName(target) ? target.right.text : target.text, node.name.text];
  }
  if (ts.isExportAssignment(node)) {
    const value = node.expression;
    if (ts.isIdentifier(value)) return [value.text, 'default'];
    if (ts.isPropertyAccessExpression(value)) return [value.name.text, 'default'];
  }
}

function possibleNames(index: ReturnType<typeof indexNames>, binding: ts.Node) {
  const names = new Set<string>();
  if (ts.isFunctionDeclaration(binding) || ts.isVariableDeclaration(binding)) {
    if (binding.name) names.add(binding.name.getText());
    if (ts.getCombinedModifierFlags(binding) & ts.ModifierFlags.Default) names.add('default');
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
  return [...possibleNames(index, binding)].flatMap(name =>
    (index.nodes.get(name) ?? []).filter(
      node => sources.refOf(namedUse(sources, node))?.decl === binding
    )
  );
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
