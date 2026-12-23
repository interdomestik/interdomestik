import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const schema = 'packages/database/src/schema/member-sign-in-fences.ts';
const fence = 'apps/web/src/lib/auth/member-sign-in-fence.ts';
const sqlFixtures = new Set([
  'apps/web/src/lib/auth/member-sign-in-fence.contract.test.ts',
  'packages/database/test/office-final-wait.fixture.ts',
  'packages/database/test/office-registration.fixture.ts',
  'packages/database/test/runtime-grants.manifest.ts',
]);

function forbiddenReferences(matches) {
  return matches.filter(line => {
    const [file, , ...parts] = line.split(':');
    if (file === fence || file === 'scripts/ci/member-sign-in-fence.test.mjs') return false;
    const source = parts.join(':');
    if (file === schema)
      return (
        source.trim() !== "export const memberSignInFences = pgTable('member_sign_in_fences', {"
      );
    return !sqlFixtures.has(file) || source.includes('memberSignInFences');
  });
}

test('rejects direct, aliased, namespace and raw SQL access outside the fence', () => {
  const violations = [
    'apps/web/src/feature.ts:1:import { memberSignInFences as f } from "schema"',
    'packages/other/src/lib.ts:3:db.delete(schema.memberSignInFences)',
    'tools/write.mjs:2:delete from member_sign_in_fences',
    schema + ':92:export const alias = memberSignInFences',
  ];
  assert.deepEqual(
    forbiddenReferences([...violations, fence + ':4:memberSignInFences']),
    violations
  );
});

test('only the fence module may use the exported member sign-in fence table', () => {
  const matches = execFileSync(
    '/usr/bin/git',
    [
      'grep',
      '-n',
      '--untracked',
      '-E',
      'memberSignInFences|member_sign_in_fences',
      '--',
      '*.ts',
      '*.tsx',
      '*.mts',
      '*.cts',
      '*.js',
      '*.jsx',
      '*.mjs',
      '*.cjs',
    ],
    { cwd: root, encoding: 'utf8' }
  )
    .trimEnd()
    .split('\n');
  assert.ok(matches.some(line => line.startsWith(schema + ':')));
  assert.deepEqual(
    forbiddenReferences(matches).map(line => line.split(':', 2).join(':')),
    []
  );
});

test('the fenced auth adapter keeps provider transactions as-is', () => {
  // memberFencePlugin runs the provider transaction callback on the fenced storage itself. A database
  // transaction option on the drizzle adapter would be silently discarded, so refuse it here.
  const file = 'apps/web/src/lib/auth/schema.ts';
  const source = ts.createSourceFile(
    file,
    readFileSync(new URL(file, `file://${root}`), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const calls = [];
  const visit = node => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'drizzleAdapter'
    )
      calls.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.equal(calls.length, 1);
  const [, config] = calls[0].arguments;
  assert.ok(config && ts.isObjectLiteralExpression(config), 'adapter options must be a literal');
  for (const property of config.properties) {
    assert.ok(ts.isPropertyAssignment(property), 'adapter options must be plain assignments');
    assert.ok(ts.isIdentifier(property.name), 'adapter option keys must be identifiers');
    assert.notEqual(property.name.text, 'transaction', 'memberFencePlugin requires no transaction');
  }
});
