import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * next-intl keeps one configuration per request for calls that name no locale. A not-found page or
 * a client navigation can ask for it before setRequestLocale ran, and every later getMessages()
 * then answers in the default locale. A page therefore names its locale: getMessages({ locale }).
 */
const SOURCE_ROOT = path.resolve(__dirname, '..');

// The admin layout is fixed with the office pages, which carry its own test for the named locale.
const FIXED_ELSEWHERE = new Set(['app/[locale]/admin/_core.entry.tsx']);

function namesLocale(call: ts.CallExpression): boolean {
  const [options] = call.arguments;
  if (!options || !ts.isObjectLiteralExpression(options)) return false;
  return options.properties.some(property => property.name?.getText() === 'locale');
}

function unnamedCalls(fileName: string, source: string): number[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const localNames = new Set<string>();
  const lines: number[] = [];

  const visit = (node: ts.Node) => {
    if (
      ts.isImportDeclaration(node) &&
      (node.moduleSpecifier as ts.StringLiteral).text === 'next-intl/server'
    ) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          if ((element.propertyName ?? element.name).text === 'getMessages')
            localNames.add(element.name.text);
        }
      }
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      localNames.has(node.expression.text) &&
      !namesLocale(node)
    ) {
      lines.push(file.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

function sourceFiles(): string[] {
  return (readdirSync(SOURCE_ROOT, { recursive: true }) as string[])
    .map(file => file.split(path.sep).join('/'))
    .filter(file => /\.tsx?$/.test(file) && !/\.(test|spec)\.tsx?$/.test(file));
}

describe('page language contract', () => {
  it('every server call for messages names its locale', () => {
    const offenders = sourceFiles()
      .filter(file => !FIXED_ELSEWHERE.has(file))
      .flatMap(file =>
        unnamedCalls(file, readFileSync(path.join(SOURCE_ROOT, file), 'utf8')).map(
          line => `${file}:${line}`
        )
      );

    expect(offenders).toEqual([]);
  });

  it.each([
    ['no argument', 'await getMessages();', [2]],
    ['an empty object', 'await getMessages({});', [2]],
    ['a named locale', 'await getMessages({ locale });', []],
    ['a renamed locale', 'await getMessages({ locale: chosen });', []],
    ['another function of that name elsewhere', 'other.getMessages();', []],
  ])('reads %s', (_case, call, lines) => {
    const source = `import { getMessages } from 'next-intl/server';\n${call}`;
    expect(unnamedCalls('case.ts', source)).toEqual(lines);
  });

  it('follows an import alias and ignores a local function', () => {
    const alias = `import { getMessages as read } from 'next-intl/server';\nawait read();`;
    expect(unnamedCalls('case.ts', alias)).toEqual([2]);
    expect(unnamedCalls('case.ts', 'const getMessages = () => 1;\ngetMessages();')).toEqual([]);
  });
});
