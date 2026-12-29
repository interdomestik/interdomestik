// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const tableName = /\b(?:claimDocuments|claim_documents)\b/;
const physicalTable = /\bclaim_documents\b/i;
const rawWrite = /\b(?:update|delete|truncate)\b/i;
const rowLock = /\bfor\s+(?:no\s+key\s+)?update\b/gi;
const templateWritePrefix = /\b(?:update|delete\s+from|truncate(?:\s+table)?)\s+(?:only\s+)?$/i;
const databaseModule = /^@interdomestik\/database(?:\/schema)?$/;
const databaseNamespace =
  /import\s+\*\s+as\s+\w+\s+from\s*['"](?:@interdomestik\/database(?:\/schema)?|\.{1,2}\/schema)['"]/;
const possibleWrite = /\b(?:update|delete|truncate|onConflictDoUpdate)\b/i;
const schemaDir = resolve(root, 'packages/database/src/schema');
const otherTables = new Set(
  readdirSync(schemaDir)
    .filter(name => name.endsWith('.ts'))
    .flatMap(name =>
      Array.from(
        readFileSync(join(schemaDir, name), 'utf8').matchAll(
          /export const (\w+)\s*=\s*pgTable\(\s*['"]([^'"]+)['"]/g
        ),
        match => (match[2] === 'claim_documents' ? [] : [match[1]])
      ).flat()
    )
);

function member(node: ts.Expression): { owner: ts.Expression; name: string } | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return { owner: node.expression, name: node.name.text };
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return { owner: node.expression, name: node.argumentExpression.text };
  }
}

function importsFrom(node: ts.Node, matches: (specifier: string) => boolean) {
  const parent = node.parent;
  return (
    ts.isImportDeclaration(parent) &&
    ts.isStringLiteral(parent.moduleSpecifier) &&
    matches(parent.moduleSpecifier.text)
  );
}

function sourceChecker(source: ts.SourceFile) {
  const options = { noLib: true, noResolve: true };
  const host: ts.CompilerHost = {
    ...ts.createCompilerHost(options),
    getSourceFile: name => (name === source.fileName ? source : undefined),
  };
  return ts.createProgram([source.fileName], options, host).getTypeChecker();
}

function sourceBindings(source: ts.SourceFile) {
  const checker = sourceChecker(source);
  const databaseSource = (specifier: string) =>
    databaseModule.test(specifier) ||
    (specifier.startsWith('.') && resolve(dirname(source.fileName), specifier) === schemaDir);
  const declarationOf = (node: ts.Node) => checker.getSymbolAtLocation(node)?.declarations?.[0];

  function isOtherTable(node: ts.Expression, seen = new Set<ts.Node>()): boolean {
    if (ts.isParenthesizedExpression(node)) return isOtherTable(node.expression, seen);
    const property = member(node);
    if (property) return otherTables.has(property.name) && isDatabaseNamespace(property.owner);
    if (!ts.isIdentifier(node)) return false;
    const declaration = declarationOf(node);
    if (!declaration || seen.has(declaration)) return false;
    seen.add(declaration);
    if (ts.isImportSpecifier(declaration)) {
      return (
        importsFrom(declaration.parent.parent, databaseSource) &&
        otherTables.has((declaration.propertyName ?? declaration.name).text)
      );
    }
    if (ts.isVariableDeclaration(declaration)) {
      return Boolean(
        declaration.initializer &&
        declaration.parent.flags & ts.NodeFlags.Const &&
        isOtherTable(declaration.initializer, seen)
      );
    }
    if (ts.isBindingElement(declaration)) return isOtherBinding(declaration);
    return false;
  }

  function isDatabaseNamespace(owner: ts.Expression) {
    if (!ts.isIdentifier(owner)) return false;
    const declaration = declarationOf(owner);
    return (
      !!declaration &&
      ts.isNamespaceImport(declaration) &&
      importsFrom(declaration.parent, databaseSource)
    );
  }

  function isOtherBinding(binding: ts.BindingElement) {
    const variable = binding.parent.parent;
    const name = binding.propertyName ?? binding.name;
    return (
      ts.isVariableDeclaration(variable) &&
      Boolean(variable.parent.flags & ts.NodeFlags.Const) &&
      !!variable.initializer &&
      ts.isIdentifier(name) &&
      otherTables.has(name.text) &&
      isDatabaseNamespace(variable.initializer)
    );
  }

  function callMember(callee: ts.Expression, seen = new Set<ts.Node>()): ReturnType<typeof member> {
    const property = member(callee);
    if (property) return property;
    if (!ts.isIdentifier(callee)) return undefined;
    const declaration = declarationOf(callee);
    if (!declaration || seen.has(declaration)) return undefined;
    seen.add(declaration);
    if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
      return callMember(declaration.initializer, seen);
    }
    if (ts.isBindingElement(declaration)) {
      const variable = declaration.parent.parent;
      const name = declaration.propertyName ?? declaration.name;
      if (ts.isVariableDeclaration(variable) && variable.initializer && ts.isIdentifier(name)) {
        return { owner: variable.initializer, name: name.text };
      }
    }
  }

  function isHashUpdate(owner: ts.Expression) {
    if (!ts.isCallExpression(owner) || !ts.isIdentifier(owner.expression)) return false;
    const declaration = declarationOf(owner.expression);
    return (
      !!declaration &&
      ts.isImportSpecifier(declaration) &&
      (declaration.propertyName ?? declaration.name).text === 'createHash' &&
      importsFrom(declaration.parent.parent, specifier => /^(?:node:)?crypto$/.test(specifier))
    );
  }

  return { isOtherTable, callMember, isHashUpdate };
}

function insertTable(receiver: ts.Expression): ts.Expression | undefined {
  if (!ts.isCallExpression(receiver)) return undefined;
  const call = member(receiver.expression);
  if (!call) return undefined;
  return call.name === 'insert' ? receiver.arguments[0] : insertTable(call.owner);
}

function writesToClaimDocuments(source: ts.SourceFile) {
  const { isOtherTable, callMember, isHashUpdate } = sourceBindings(source);
  const unproved = (argument?: ts.Expression) => !argument || !isOtherTable(argument);

  function rawSqlWrite(text: string) {
    return physicalTable.test(text) && rawWrite.test(text.replaceAll(rowLock, ''));
  }

  function sqlWrite(node: ts.Node) {
    if (ts.isStringLiteralLike(node)) return rawSqlWrite(node.text);
    if (!ts.isTemplateExpression(node)) return false;
    const literals = [node.head.text, ...node.templateSpans.map(span => span.literal.text)];
    const text = literals.join(' ');
    if (rawSqlWrite(text)) return true;
    return node.templateSpans.some(
      ({ expression }, index) => templateWritePrefix.test(literals[index]) && unproved(expression)
    );
  }

  function methodWrite(node: ts.CallExpression) {
    const call = callMember(node.expression);
    if (!call) return false;
    if (call.name === 'onConflictDoUpdate') return unproved(insertTable(call.owner));
    if (call.name === 'delete') return unproved(node.arguments[0]);
    return call.name === 'update' && !isHashUpdate(call.owner) && unproved(node.arguments[0]);
  }

  function inspect(node: ts.Node): boolean {
    if (ts.isCallExpression(node) && methodWrite(node)) return true;
    return sqlWrite(node) || (ts.forEachChild(node, child => inspect(child) || undefined) ?? false);
  }

  return inspect(source);
}

function productWrites(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const name = entry.name;
    const path = join(directory, name);
    if (entry.isDirectory()) {
      return /^(?:__tests__|__mocks__|test|testing|seed(?:-|$))/.test(name)
        ? []
        : productWrites(path);
    }
    if (!/\.[cm]?[jt]sx?$/.test(name) || /\.(?:test|spec|fixture|test-support)\./.test(name))
      return [];
    const text = readFileSync(path, 'utf8');
    if (!possibleWrite.test(text)) return [];
    if (!tableName.test(text) && !databaseNamespace.test(text)) return [];
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    return writesToClaimDocuments(source) ? [relative(root, path)] : [];
  });
}

it('requires a chosen document version if product code can replace or remove document rows', () => {
  const directories = [
    resolve(root, 'apps/web/src'),
    ...readdirSync(resolve(root, 'packages'), { withFileTypes: true })
      .filter(
        entry =>
          entry.isDirectory() && readdirSync(join(root, 'packages', entry.name)).includes('src')
      )
      .map(entry => resolve(root, 'packages', entry.name, 'src')),
  ];
  expect(
    directories.flatMap(productWrites),
    'Recipient proof needs a chosen document version in the command when product code can update or delete claim_documents.'
  ).toEqual([]);
}, 60_000);

it.each([
  'db.update(schema.claimDocuments).set({ name })',
  'const docs = claimDocuments; await tx.delete(docs).where(eq(docs.id, id))',
  'const docs = claimDocuments; await tx.update(docs).set(patch).where(eq(docs.id, id))',
  "import { claimDocuments as documents } from '@interdomestik/database/schema'; const docs = documents; tx.delete(docs)",
  "import * as store from '@interdomestik/database/schema'; const docs = store.claimDocuments; tx.delete(docs)",
  'const { claimDocuments: docs } = schema; tx.delete(docs)',
  'function remove(table) { return tx.delete(table) }; remove(claimDocuments)',
  "import * as store from '@interdomestik/database/schema'; tx.with(scope).update(getTable(store)).set(patch)",
  'tx.execute(sql`WITH source AS (SELECT * FROM claim_documents) UPDATE another_table SET x = 0`)',
  "const docs = claimDocuments; tx['delete'](docs)",
  'const mutate = tx.update; mutate(claimDocuments)',
  'const { delete: remove } = tx; remove(claimDocuments)',
  "import { claims as docs, claimDocuments } from '@interdomestik/database/schema'; function write(docs) { tx.update(docs) }",
  "import { claimDocuments as docs } from '@interdomestik/database/schema'; db.delete(docs).where(filter)",
  'tx.insert(claimDocuments).values(row).onConflictDoUpdate({ set: row })',
  'tx.execute(sql`DELETE FROM public."claim_documents" WHERE id = ${id}`)',
  'tx.execute(sql`UPDATE ${schema.claimDocuments} SET name = ${name}`)',
])('detects a product write in %s', text => {
  expect(
    writesToClaimDocuments(ts.createSourceFile('example.ts', text, ts.ScriptTarget.Latest, true))
  ).toBe(true);
});

it.each([
  "import { claims as cases, claimDocuments } from '@interdomestik/database/schema'; const other = cases; tx.delete(other)",
  "import * as schema from '@interdomestik/database/schema'; tx.select().from(schema.claimDocuments); tx.update(schema.claims)",
  "import * as schema from '@interdomestik/database/schema'; const { claims, claimDocuments } = schema; tx.update(claims)",
  "import { claims, claimDocuments } from '@interdomestik/database/schema'; tx.insert(claims).values(row).onConflictDoUpdate(patch)",
  "import { claims, claimDocuments } from '@interdomestik/database/schema'; tx.execute(sql`UPDATE ${claims} SET x = 0`)",
  'tx.execute(sql`SELECT * FROM claim_documents FOR UPDATE`)',
  "import { createHash as hash } from 'node:crypto'; hash('sha256').update(claimDocuments.id)",
])('allows writes confined to another table in %s', text => {
  expect(
    writesToClaimDocuments(ts.createSourceFile('example.ts', text, ts.ScriptTarget.Latest, true))
  ).toBe(false);
});
