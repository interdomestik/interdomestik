import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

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

/** Components that translate a key their caller names: component to attribute. */
const KEY_PROPS: Readonly<Record<string, string>> = { LocalizedPageSkeleton: 'titleKey' };

const relative = (file: string) => path.relative(SRC, file).split(path.sep).join('/');

// Test files and fixtures render providers of their own; they are not part of any area.
const TEST_ONLY = /[.-](test|test-support|fixtures?|d)\.tsx?$|\/tests\//;

export function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    if (!/\.tsx?$/.test(entry.name) || TEST_ONLY.test(relative(full))) return [];
    // A module that imports vitest cannot ship, whatever it is called.
    return /from 'vitest'/.test(readFileSync(full, 'utf8')) ? [] : [relative(full)];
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

function each(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, child => each(child, visit));
}

/** The key, or the namespace of a template key, that a translator call names; else nothing. */
function readableKey(first: ts.Expression | undefined): string | null {
  if (first && ts.isStringLiteralLike(first)) return first.text;
  if (first && ts.isTemplateExpression(first) && first.head.text.includes('.'))
    return first.head.text.split('.')[0];
  return null;
}

/** A declaration or property name, not a use of the value. */
function isName(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name === node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  return (
    (ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isJsxAttribute(parent)) &&
    parent.name === node
  );
}

/**
 * How a bare translator is used: `t(x)` and `t.rich(x)` name a key; anything else (handed on as a
 * value, returned, listed) leaves the walk blind.
 */
function bareUse(node: ts.Identifier): { key: string | null } {
  const parent = node.parent;
  const method =
    ts.isPropertyAccessExpression(parent) &&
    ['rich', 'raw', 'markup', 'has'].includes(parent.name.text);
  const callee: ts.Node = method ? parent : node;
  const call = callee.parent;
  if (!ts.isCallExpression(call) || call.expression !== callee) return { key: null };
  return { key: readableKey(call.arguments[0]) };
}

// next-intl is imported only by these names, unrenamed; anything else is a finding.
const INTL = /^(next-intl|use-intl(\/.*)?)$/;
const PLAIN_IMPORTS = [
  'AbstractIntlMessages',
  'IntlErrorCode',
  'NextIntlClientProvider',
  'createTranslator',
  'useFormatter',
  'useLocale',
  'useNow',
  'useTranslations',
];
/** Components the walk judges by their JSX element, so they may appear in no other way. */
const ELEMENTS = ['NextIntlClientProvider', ...Object.keys(KEY_PROPS)];

/** A module specifier of next-intl written in any way but a plain or type-only import. */
function oddSpecifier(node: ts.StringLiteralLike): boolean {
  const parent = node.parent;
  if (!INTL.test(node.text) || ts.isLiteralTypeNode(parent)) return false;
  if (!ts.isImportDeclaration(parent)) return true;
  const clause = parent.importClause;
  if (clause?.isTypeOnly) return false;
  const named = clause?.namedBindings;
  if (!clause || clause.name || !named || !ts.isNamedImports(named)) return true;
  return named.elements.some(
    element => element.propertyName !== undefined || !PLAIN_IMPORTS.includes(element.name.text)
  );
}

/** The name in `const <name> = useTranslations(...)`; nothing for any other shape of the call. */
function boundName(call: ts.Node): string | null {
  const declaration = call.parent;
  if (!ts.isVariableDeclaration(declaration) || declaration.initializer !== call) return null;
  if (!ts.isIdentifier(declaration.name)) return null;
  return declaration.parent.flags & ts.NodeFlags.Const ? declaration.name.text : null;
}

/** Whether a mention of `useTranslations` or of a judged component is one of its plain forms. */
function isPlain(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isImportSpecifier(parent)) return parent.propertyName === undefined;
  if (node.text === 'useTranslations') {
    if (ts.isTypeQueryNode(parent)) return true;
    return ts.isCallExpression(parent) && parent.expression === node && boundName(parent) !== null;
  }
  if (ts.isFunctionDeclaration(parent)) return true;
  return (
    ts.isJsxOpeningElement(parent) ||
    ts.isJsxSelfClosingElement(parent) ||
    ts.isJsxClosingElement(parent)
  );
}

/** What a module's text asks a translator for, and every form the walk refuses. */
function inspect(file: string, source: ts.SourceFile) {
  const keys: string[] = [];
  const literals: string[] = [];
  const handedKeys: string[] = [];
  const findings: string[] = [];
  const bare = new Set<string>();
  let providers = 0;
  const refuse = (node: ts.Node) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    findings.push(`${file}:${line + 1} ${node.getText(source)}`);
  };
  each(source, node => {
    if (ts.isStringLiteralLike(node)) {
      if (node.text.includes('.')) literals.push(node.text);
      if (oddSpecifier(node)) refuse(node.parent);
    }
    if (ts.isIdentifier(node)) {
      const watched = node.text === 'useTranslations' || ELEMENTS.includes(node.text);
      if (watched && !isPlain(node)) refuse(node.parent);
    }
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useTranslations') {
      const [first] = node.arguments;
      const name = boundName(node);
      if (first && ts.isStringLiteralLike(first)) keys.push(first.text);
      else if (!first && name) bare.add(name);
      else keys.push(`<unreadable: ${node.getText(source)}>`);
    }
    if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
    const tag = node.tagName.getText(source);
    if (tag === 'NextIntlClientProvider') providers += 1;
    if (!(tag in KEY_PROPS)) return;
    const attributes = node.attributes.properties;
    const value = attributes
      .filter(ts.isJsxAttribute)
      .find(attribute => attribute.name.getText(source) === KEY_PROPS[tag])?.initializer;
    const readable = value && ts.isStringLiteral(value) && attributes.every(ts.isJsxAttribute);
    handedKeys.push(readable ? value.text : `<unreadable: ${node.getText(source)}>`);
  });
  let open = false;
  each(source, node => {
    if (!ts.isIdentifier(node) || !bare.has(node.text) || isName(node)) return;
    const { key } = bareUse(node);
    if (key === null) open = true;
    else keys.push(key);
  });
  return { keys, open, literals, handedKeys, findings, providers };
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
    ...inspect(file, source),
  };
  cache.set(file, parsed);
  return parsed;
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
