import ts from 'typescript';

// What one module's text asks next-intl for. The walk over modules is in area-namespaces.test-support.

/** Components that translate a key their caller names: component to attribute. */
const KEY_PROPS: Readonly<Record<string, string>> = { LocalizedPageSkeleton: 'titleKey' };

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
const PLAIN_IMPORTS = new Set([
  'AbstractIntlMessages',
  'IntlErrorCode',
  'NextIntlClientProvider',
  'createTranslator',
  'useFormatter',
  'useLocale',
  'useNow',
  'useTranslations',
]);
/** Components the walk judges by their JSX element, so they may appear in no other way. */
const ELEMENTS = new Set(['NextIntlClientProvider', ...Object.keys(KEY_PROPS)]);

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
    element => element.propertyName !== undefined || !PLAIN_IMPORTS.has(element.name.text)
  );
}

/** The name in `const <name> = useTranslations(...)`; nothing for any other shape of the call. */
function boundName(call: ts.Node): string | null {
  const declaration = call.parent;
  if (!ts.isVariableDeclaration(declaration) || declaration.initializer !== call) return null;
  if (!ts.isIdentifier(declaration.name)) return null;
  const keyword = declaration.parent.getFirstToken()?.kind;
  return keyword === ts.SyntaxKind.ConstKeyword ? declaration.name.text : null;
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

type Found = {
  keys: string[];
  literals: string[];
  handedKeys: string[];
  findings: string[];
  /** Names bound to a translator without a namespace. */
  bare: Set<string>;
  providers: number;
};

/** A mention of next-intl or of a judged component that the walk refuses. */
function isRefused(node: ts.Node): boolean {
  if (ts.isStringLiteralLike(node)) return oddSpecifier(node);
  if (!ts.isIdentifier(node)) return false;
  // An escape in a name hides it from every comparison below.
  if (node.getText().includes('\\')) return true;
  const watched = node.text === 'useTranslations' || ELEMENTS.has(node.text);
  return watched && !isPlain(node);
}

/** Notes the namespace of a `useTranslations` call, or the name of a bare translator. */
function readCall(node: ts.Node, source: ts.SourceFile, found: Found) {
  if (!ts.isCallExpression(node) || node.expression.getText(source) !== 'useTranslations') return;
  const [first] = node.arguments;
  const name = boundName(node);
  if (first && ts.isStringLiteralLike(first)) found.keys.push(first.text);
  else if (!first && name) found.bare.add(name);
  else found.keys.push(`<unreadable: ${node.getText(source)}>`);
}

/** The key an element of a `KEY_PROPS` component is handed, or a mark that it cannot be read. */
function handedKey(node: ts.JsxOpeningLikeElement, tag: string, source: ts.SourceFile): string {
  const attributes = node.attributes.properties;
  const value = attributes
    .filter(ts.isJsxAttribute)
    .find(attribute => attribute.name.getText(source) === KEY_PROPS[tag])?.initializer;
  const readable = value && ts.isStringLiteral(value) && attributes.every(ts.isJsxAttribute);
  return readable ? value.text : `<unreadable: ${node.getText(source)}>`;
}

/** Counts a provider element and notes the key handed to a judged component. */
function readElement(node: ts.Node, source: ts.SourceFile, found: Found) {
  if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
  const tag = node.tagName.getText(source);
  if (tag === 'NextIntlClientProvider') found.providers += 1;
  if (tag in KEY_PROPS) found.handedKeys.push(handedKey(node, tag, source));
}

/** The keys the bare translators name; `open` when one is used in a way the walk cannot read. */
function readBare(source: ts.SourceFile, { bare, keys }: Found): boolean {
  let open = false;
  each(source, node => {
    if (!ts.isIdentifier(node) || !bare.has(node.text) || isName(node)) return;
    const { key } = bareUse(node);
    if (key === null) open = true;
    else keys.push(key);
  });
  return open;
}

/** What a module's text asks a translator for, and every form the walk refuses. */
export function inspect(file: string, source: ts.SourceFile) {
  const found: Found = {
    keys: [],
    literals: [],
    handedKeys: [],
    findings: [],
    bare: new Set(),
    providers: 0,
  };
  const refuse = (node: ts.Node) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    found.findings.push(`${file}:${line + 1} ${node.getText(source)}`);
  };
  each(source, node => {
    if (ts.isStringLiteralLike(node) && node.text.includes('.')) found.literals.push(node.text);
    if (isRefused(node)) refuse(node.parent);
    readCall(node, source, found);
    readElement(node, source, found);
  });
  const open = readBare(source, found);
  const { keys, literals, handedKeys, findings, providers } = found;
  return { keys, open, literals, handedKeys, findings, providers };
}
