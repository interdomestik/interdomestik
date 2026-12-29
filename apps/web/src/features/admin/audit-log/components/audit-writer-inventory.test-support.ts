import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { collectForwardedWriters } from './audit-forwarded-writers.test-support';

export const auditFields = ['action', 'entityType', 'actorRole'] as const;
export type AuditField = (typeof auditFields)[number];
export type AuditWriterCode = { field: AuditField; code: string; file: string; line: number };
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../..');
const web = 'apps/web/src';

function sources(dir: string): string[] {
  if (!existsSync(join(repo, dir))) return [];
  return readdirSync(join(repo, dir), { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return /^(?:__.*__|test|fixtures?|mocks?|seed.*)$/.test(entry.name) ? [] : sources(path);
    }
    return /\.tsx?$/.test(entry.name) &&
      !/(?:\.(?:test|spec|d)\.)|(?:(?:fixture|test-support|test-helper|bootstrap|mocks)\.[^.]+$)/.test(
        entry.name
      )
      ? [path]
      : [];
  });
}

function callName(node: ts.Expression): string {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return ts.isIdentifier(node) ? node.text : '';
}

function walk(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node);
  node.forEachChild(child => walk(child, visit));
}

function sourceFile(file: string, source = readFileSync(join(repo, file), 'utf8')) {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
}

function definition(source: ts.SourceFile, name: string) {
  let found: ts.VariableDeclaration | ts.ParameterDeclaration | undefined;
  walk(source, node => {
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && node.name.getText() === name) {
      found ??= node;
    }
  });
  return found?.initializer ?? found?.type;
}

function importedValue(source: ts.SourceFile, name: string) {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue;
    const specifier = statement.moduleSpecifier.text;
    if (!specifier.startsWith('.')) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const binding = bindings.elements.find(item => item.name.text === name);
    if (!binding) continue;
    const file = resolve(repo, source.fileName, '..', specifier) + '.ts';
    if (existsSync(file)) {
      return definition(
        sourceFile(relative(repo, file)),
        (binding.propertyName ?? binding.name).text
      );
    }
  }
}

function identifierValue(node: ts.Identifier) {
  const source = node.getSourceFile();
  return definition(source, node.text) ?? importedValue(source, node.text);
}

function strings(node: ts.Node | undefined, depth = 0): string[] {
  if (!node || depth > 8) return [];
  const read = (child: ts.Node | undefined) => strings(child, depth + 1);
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isLiteralTypeNode(node) || ts.isUnionTypeNode(node) || ts.isArrayLiteralExpression(node)) {
    return node
      .getChildren()
      .flatMap(child =>
        child.kind === ts.SyntaxKind.SyntaxList ? child.getChildren().flatMap(read) : read(child)
      );
  }
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return read(node.expression);
  if (ts.isConditionalExpression(node)) return [...read(node.whenTrue), ...read(node.whenFalse)];
  if (
    ts.isBinaryExpression(node) &&
    [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(
      node.operatorToken.kind
    )
  ) {
    return [...read(node.left), ...read(node.right)];
  }
  if (ts.isIdentifier(node)) return read(identifierValue(node));
  return [];
}

function rowArguments(call: ts.CallExpression): readonly ts.Expression[] {
  const name = callName(call.expression);
  if (name === 'values' && ts.isPropertyAccessExpression(call.expression)) {
    const insert = call.expression.expression;
    if (
      ts.isCallExpression(insert) &&
      callName(insert.expression) === 'insert' &&
      /(?:^|\.)auditLog$/.test(insert.arguments[0]?.getText() ?? '')
    )
      return call.arguments;
  }
  if (
    [
      'logAuditEvent',
      'writeAuditEvent',
      'appendAnonymousTenantAuditEvent',
      'buildDocumentAudit',
      'insertRegisterAudit',
      'writeContactAudit',
      'auditReceipt',
    ].includes(name)
  ) {
    return call.arguments;
  }
  if (name === 'writeSponsorAudit') return call.arguments.slice(2);
  if (call.expression.getText() === 'params.deps.audit') return call.arguments;
  return [];
}

type RecordCodes = (field: AuditField, node: ts.Node, codes?: string[]) => void;

function readAuditObject(node: ts.ObjectLiteralExpression, add: RecordCodes) {
  for (const field of auditFields) {
    const property = node.properties.find(item => item.name?.getText() === field);
    if (property && ts.isPropertyAssignment(property)) add(field, property.initializer);
    if (property && ts.isShorthandPropertyAssignment(property)) add(field, property.name);
  }
}

function visitAuditRow(node: ts.Node, add: RecordCodes, depth = 0) {
  if (depth > 8) return;
  const read = (child: ts.Node) => visitAuditRow(child, add, depth + 1);
  if (ts.isIdentifier(node)) {
    const local = definition(node.getSourceFile(), node.text);
    if (local) read(local);
    return;
  }
  if (ts.isArrayLiteralExpression(node)) {
    node.elements.forEach(read);
    return;
  }
  if (ts.isParenthesizedExpression(node) || ts.isSpreadElement(node)) {
    read(node.expression);
    return;
  }
  if (ts.isArrowFunction(node)) {
    read(node.body);
    return;
  }
  if (ts.isCallExpression(node) && callName(node.expression) === 'map') {
    node.arguments.forEach(read);
    return;
  }
  if (ts.isObjectLiteralExpression(node)) readAuditObject(node, add);
}

function collectTs(file: string, entries: AuditWriterCode[]) {
  const text = readFileSync(join(repo, file), 'utf8');
  if (!/auditLog|[Aa]udit|raisePilotTrigger|role: text\('role'\)/.test(text)) return;
  const source = sourceFile(file, text);
  const add = (field: AuditField, node: ts.Node, codes = strings(node)) => {
    for (const code of codes)
      entries.push({
        field,
        code,
        file,
        line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      });
  };

  const positional = new Map<string, number>([
    ['logAudit', 2],
    ['recordNoteEvent', 1],
    ['insertFreeStartDraftAudit', 2],
    ['raisePilotTrigger', 1],
  ]);
  walk(source, node => {
    if (ts.isCallExpression(node)) {
      rowArguments(node).forEach(argument => visitAuditRow(argument, add));
      const name = callName(node.expression);
      const index = positional.get(name);
      const argument = index === undefined ? undefined : node.arguments[index];
      if (argument) {
        const codes = strings(argument);
        add(
          'action',
          argument,
          name === 'raisePilotTrigger' ? codes.map(code => 'pilot_trigger.' + code) : codes
        );
      }
      if (name === 'raisePilotTrigger')
        node.arguments.slice(2, 3).forEach(argument => visitAuditRow(argument, add));
    }
  });
}

export function discoverAuditWriters(): AuditWriterCode[] {
  const entries: AuditWriterCode[] = [];
  const packages = readdirSync(join(repo, 'packages'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => join('packages', entry.name, 'src'));
  for (const file of [web, ...packages].flatMap(sources)) collectTs(file, entries);
  collectForwardedWriters(repo, entries);
  return entries;
}
