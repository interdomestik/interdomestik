import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { inspect } from './area-namespaces.inspect.test-support';

export const SRC = path.resolve(__dirname, '..');

/** A translator namespace (or full key) that a client module asks its provider for. */
export type ClientUse = Readonly<{ file: string; key: string }>;

type Module = Readonly<{
  client: boolean;
  action: boolean;
  imports: string[];
  keys: string[];
  /** Uses of next-intl that are not one of the plain forms, as `file:line code`. */
  findings: string[];
  providers: number;
  /** A translator without a namespace is used in a way the walk cannot read. */
  open: boolean;
  /** String literals with a dot; those that begin with a namespace are keys. */
  literals: string[];
  /** Keys handed by name to a component that translates them. */
  handedKeys: string[];
}>;

const relative = (file: string) => path.relative(SRC, file).split(path.sep).join('/');

// Test code renders providers of its own and is not part of any area. Its name says so, never its
// content; `listModules` takes back what a live module imports.
const TEST_DIRECTORY = /^test\/|\/(tests|__tests__|__fixtures__)\//;
const TEST_HELPER = 'test-(support|mocks|helpers|utils|env|bootstrap|setup)';
const TEST_NAME = new RegExp(
  String.raw`\.(test|spec)\.tsx?$|[.-](${TEST_HELPER}|mocks?|mocks\.setup|fixtures?|d)\.tsx?$`
);

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    const file = relative(full);
    if (!/\.tsx?$/.test(file) || TEST_DIRECTORY.test(file) || TEST_NAME.test(file)) return [];
    return [file];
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

function parse(file: string): ts.SourceFile {
  const text = readFileSync(path.join(SRC, file), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** An address built at run time that ends in .json loads texts, never a module. */
function isCatalogue(node: ts.Expression): boolean {
  return (
    ts.isTemplateExpression(node) && !!node.templateSpans.at(-1)?.literal.text.endsWith('.json')
  );
}

const cache = new Map<string, Module>();

function readModule(file: string): Module {
  const cached = cache.get(file);
  if (cached) return cached;
  const source = parse(file);
  const [head] = source.statements;
  const directive =
    head && ts.isExpressionStatement(head) && ts.isStringLiteral(head.expression)
      ? head.expression.text
      : '';
  const specifiers: string[] = [];
  // An import whose target only exists at run time could load anything: the contract refuses it.
  const unread: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !isTypeOnly(node))
        specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [first] = node.arguments;
      if (first && ts.isStringLiteralLike(first)) specifiers.push(first.text);
      else if (!first || !isCatalogue(first)) unread.push(`${file} ${node.getText(source)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const read = inspect(file, source);
  const parsed: Module = {
    client: directive === 'use client',
    action: directive === 'use server',
    imports: specifiers.flatMap(specifier => resolveImport(file, specifier) ?? []),
    ...read,
    findings: [...read.findings, ...unread],
  };
  cache.set(file, parsed);
  return parsed;
}

/**
 * Every module of the app: the files not named as test code, and whatever those import. So a live
 * module stays in the contract even when its name reads like a test.
 */
export function listModules(): (readonly [file: string, module: Module])[] {
  const files = new Set(listFiles(SRC));
  // A set also visits what is added while it is walked.
  for (const file of files) for (const next of readModule(file).imports) files.add(next);
  return [...files].map(file => [file, readModule(file)] as const);
}

/** Namespaces of each module that asks for keys the walk cannot read. */
export type DynamicKeys = Readonly<Record<string, readonly string[]>>;

/**
 * What a module asks for. A module with unreadable keys must be listed: then its listed namespaces
 * count, and every full key it spells out must belong to one of them.
 */
function asks(file: string, node: Module, dynamic: DynamicKeys, all: readonly string[]): string[] {
  if (!node.open) return node.keys;
  const listed = dynamic[file];
  if (!listed) return [...node.keys, '<dynamic keys: list this module and its namespaces>'];
  const spelled = node.literals.filter(key => all.includes(key.split('.')[0]));
  const strays = spelled.filter(key => !listed.includes(key.split('.')[0]));
  return [...node.keys, ...listed, ...spelled, ...strays.map(key => `<unlisted: ${key}>`)];
}

export { readModule };

/**
 * Walks the import graph from the entry files and returns what the client side of that graph
 * asks for. Everything imported below a `'use client'` module is client code. `stops` are
 * modules that hand their own messages to what they render; the walk does not pass them.
 */
export function clientUses(
  entries: readonly string[],
  stops: ReadonlySet<string>,
  dynamic: DynamicKeys,
  namespaces: readonly string[]
): ClientUse[] {
  const uses: ClientUse[] = [];
  const seen = new Set<string>();
  const walk = (file: string, below: boolean) => {
    const node = readModule(file);
    if (node.action) return;
    const client = below || node.client;
    const visit = `${client} ${file}`;
    if (seen.has(visit)) return;
    seen.add(visit);
    const keys = client ? asks(file, node, dynamic, namespaces) : [];
    uses.push(...[...keys, ...node.handedKeys].map(key => ({ file, key })));
    if (!stops.has(file) || entries.includes(file))
      node.imports.forEach(next => walk(next, client));
  };
  entries.forEach(entry => walk(entry, false));
  return uses;
}
