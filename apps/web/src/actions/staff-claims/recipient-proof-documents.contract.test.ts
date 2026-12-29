// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const tableName = /\b(?:claimDocuments|claim_documents)\b/;
const rawWrite =
  /\b(?:update\s+(?:only\s+)?|delete\s+from\s+(?:only\s+)?|truncate\s+(?:table\s+)?)(?:["\w]+\.)?"?claim_documents\b/i;

const templateWritePrefix = /\b(?:update|delete\s+from|truncate(?:\s+table)?)\s+(?:only\s+)?$/i;

function writesToClaimDocuments(source: ts.SourceFile) {
  const names = new Set(['claimDocuments']);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const { name, propertyName } of bindings.elements) {
      if (propertyName?.text === 'claimDocuments') names.add(name.text);
    }
  }
  function mentionsTable(node: ts.Node): boolean {
    if (ts.isIdentifier(node)) return names.has(node.text);
    return ts.forEachChild(node, child => mentionsTable(child) || undefined) ?? false;
  }
  function inspect(node: ts.Node): boolean {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      if ((method === 'update' || method === 'delete') && node.arguments.some(mentionsTable))
        return true;
      if (method === 'onConflictDoUpdate' && mentionsTable(node)) return true;
    }
    if (ts.isStringLiteralLike(node) && rawWrite.test(node.text)) return true;
    if (ts.isTemplateExpression(node)) {
      if (rawWrite.test(node.getText(source))) return true;
      if (
        node.templateSpans.some(({ expression }, index) => {
          const preceding = node.templateSpans[index - 1]?.literal.text ?? node.head.text;
          return templateWritePrefix.test(preceding) && mentionsTable(expression);
        })
      )
        return true;
    }
    return ts.forEachChild(node, child => inspect(child) || undefined) ?? false;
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
    if (!tableName.test(text)) return [];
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
  "import { claimDocuments as docs } from 'schema'; db.delete(docs).where(filter)",
  'tx.insert(claimDocuments).values(row).onConflictDoUpdate({ set: row })',
  'tx.execute(sql`DELETE FROM public."claim_documents" WHERE id = ${id}`)',
  'tx.execute(sql`UPDATE ${schema.claimDocuments} SET name = ${name}`)',
])('detects a product write in %s', text => {
  expect(
    writesToClaimDocuments(ts.createSourceFile('example.ts', text, ts.ScriptTarget.Latest))
  ).toBe(true);
});
