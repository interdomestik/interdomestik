import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export const SRC = path.resolve(__dirname, '..');

/** A translator namespace (or full key) that a client module asks its provider for. */
export type ClientUse = Readonly<{ file: string; key: string }>;

type Module = Readonly<{ client: boolean; action: boolean; imports: string[]; keys: string[] }>;

const relative = (file: string) => path.relative(SRC, file).split(path.sep).join('/');

// Test files and fixtures render providers of their own; they are not part of any area.
const TEST_ONLY = /[.-](test|test-support|fixtures?|d)\.tsx?$|\/tests\//;

export function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return /\.tsx?$/.test(entry.name) && !TEST_ONLY.test(relative(full)) ? [relative(full)] : [];
  });
}

function resolveImport(from: string, specifier: string): string | null {
  if (!specifier.startsWith('@/') && !specifier.startsWith('.')) return null;
  const base = specifier.startsWith('@/')
    ? path.join(SRC, specifier.slice(2))
    : path.resolve(SRC, path.dirname(from), specifier);
  const candidates = ['.ts', '.tsx', '/index.ts', '/index.tsx', ''].map(end => base + end);
  const found = candidates.find(file => statSync(file, { throwIfNoEntry: false })?.isFile());
  return found && /\.tsx?$/.test(found) ? relative(found) : null;
}

function isTypeOnly(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly;
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  const named = clause.namedBindings;
  if (clause.name || !named || !ts.isNamedImports(named)) return false;
  return named.elements.every(element => element.isTypeOnly);
}

/** `useTranslations('a.b')` asks for `a.b`; a bare translator asks for each literal key. */
function translatorKeys(source: ts.SourceFile): string[] {
  const keys: string[] = [];
  const bare = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const [first] = node.arguments;
      if (node.expression.text === 'useTranslations') {
        if (first && ts.isStringLiteralLike(first)) keys.push(first.text);
        else if (!first && ts.isVariableDeclaration(node.parent))
          bare.add(node.parent.name.getText(source));
        else keys.push(`<unreadable: ${node.getText(source)}>`);
      } else if (bare.has(node.expression.text) && first) {
        if (ts.isStringLiteralLike(first)) keys.push(first.text);
        else if (ts.isTemplateExpression(first)) keys.push(first.head.text.split('.')[0]);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return keys;
}

const cache = new Map<string, Module>();

function readModule(file: string): Module {
  const cached = cache.get(file);
  if (cached) return cached;
  const text = readFileSync(path.join(SRC, file), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const [head] = source.statements;
  const directive =
    head && ts.isExpressionStatement(head) && ts.isStringLiteral(head.expression)
      ? head.expression.text
      : '';
  const specifiers: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !isTypeOnly(node))
        specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [first] = node.arguments;
      if (first && ts.isStringLiteral(first)) specifiers.push(first.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const parsed: Module = {
    client: directive === 'use client',
    action: directive === 'use server',
    imports: specifiers.flatMap(specifier => resolveImport(file, specifier) ?? []),
    keys: translatorKeys(source),
  };
  cache.set(file, parsed);
  return parsed;
}

/**
 * Walks the import graph from the entry files and returns what the client side of that graph
 * asks for. Everything imported below a `'use client'` module is client code. `stops` are
 * modules that hand their own messages to what they render; the walk does not pass them.
 */
export function clientUses(entries: readonly string[], stops: ReadonlySet<string>): ClientUse[] {
  const uses: ClientUse[] = [];
  const seen = new Set<string>();
  const walk = (file: string, below: boolean) => {
    const node = readModule(file);
    if (node.action) return;
    const client = below || node.client;
    const visit = `${client} ${file}`;
    if (seen.has(visit)) return;
    seen.add(visit);
    if (client) uses.push(...node.keys.map(key => ({ file, key })));
    if (!stops.has(file) || entries.includes(file))
      node.imports.forEach(next => walk(next, client));
  };
  entries.forEach(entry => walk(entry, false));
  return uses;
}
