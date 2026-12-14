import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import {
  isReleasePostgresVersion,
  RELEASE_PROOF_POSTGRES_VERSION,
} from '../src/release-postgres-version';
import { findAdminPreflightImports } from './admin-connection-preflight.support';
import {
  assertMigrationPhysicalLines,
  FROZEN_MIGRATION_ENTRY_FILES,
} from './migration-frozen-corpus.support';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(ROOT, '../..');
const TEST = join(ROOT, 'test');
const ADMIN_PREFLIGHT = join(ROOT, 'src/admin-connection-preflight.ts');
const PILOT_ROLE_COMMAND = join(ROOT, 'src/pilot-role-command.ts');
const RUNTIME = [
  join(TEST, 'pg/migration-runtime-role-fixture.test.ts'),
  join(TEST, 'migration-runtime-role-lifecycle.support.ts'),
  join(TEST, 'migration-runtime-role-fixture.support.ts'),
  join(TEST, 'migration-runtime-role-manifest.support.ts'),
];
const ALLOWED = new Set([
  ...RUNTIME,
  join(TEST, 'migration-runtime-role-fixture-boundary.test.ts'),
]);
const IMPORTS = [
  /\b(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gu,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
];
const source = (path: string) => readFileSync(path, 'utf8');

function specifiers(text: string): string[] {
  return IMPORTS.flatMap(pattern => [...text.matchAll(pattern)].map(match => match[1]!));
}

function localFile(importer: string, specifier: string): string {
  const base = resolve(dirname(importer), specifier);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')];
  const match = candidates.find(path => statSync(path, { throwIfNoEntry: false })?.isFile());
  assert.ok(match, `unresolved runtime import: ${relative(ROOT, importer)} → ${specifier}`);
  return match;
}

function closure(roots: string[]): Set<string> {
  const visited = new Set<string>();
  const pending = [...roots];
  while (pending.length) {
    const path = pending.pop()!;
    if (visited.has(path)) continue;
    assert.ok(existsSync(path), `missing runtime root: ${path}`);
    visited.add(path);
    for (const specifier of specifiers(source(path))) {
      if (specifier.startsWith('.')) pending.push(localFile(path, specifier));
    }
  }
  return visited;
}

function typescriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (
      entry.isDirectory() &&
      ['.git', '.next', 'dist', 'node_modules', 'tmp'].includes(entry.name)
    )
      return [];
    return entry.isDirectory() ? typescriptFiles(path) : /\.tsx?$/u.test(path) ? [path] : [];
  });
}

test('pins the focused command, opt-in and static collector boundary', () => {
  const packageJson = JSON.parse(source(join(ROOT, 'package.json')));
  const command = packageJson.scripts['test:migration-runtime-role'];
  assert.equal(
    command,
    'tsx --test --test-concurrency=1 test/pg/migration-runtime-role-fixture.test.ts'
  );
  assert.doesNotMatch(command, /IDA_PG_FIXTURE/u);
  const dynamic = source(RUNTIME[0]!);
  assert.doesNotMatch(dynamic, /\.(?:skip|todo)\b|IDA_PG_FIXTURE\s*=/u);
  assert.deepEqual(findAdminPreflightImports(), [
    // K1 pilot role writer (owner-approved K1 design)
    'packages/database/src/pilot-role-command.ts',
    'packages/database/src/pilot-role-connection.ts',
    'packages/database/src/staging-pg17-migration-runner.ts',
    'packages/database/test/admin-connection-preflight.support.ts',
    'packages/database/test/admin-connection-preflight.test.ts',
    'packages/database/test/pg17/staging-fresh-release.fixture.ts',
    'packages/database/test/pg17/staging-fresh-release.test.ts',
  ]);
});

test('admits only PostgreSQL 17 and pins proof to 17.12', () => {
  assert.equal(RELEASE_PROOF_POSTGRES_VERSION, 170012);
  for (const version of [170000, RELEASE_PROOF_POSTGRES_VERSION, 179999]) {
    assert.equal(isReleasePostgresVersion(version), true, `expected PostgreSQL 17: ${version}`);
  }
  for (const version of [150018, 160016, 169999, 170012.5, 180000, NaN, Infinity]) {
    assert.equal(
      isReleasePostgresVersion(version),
      false,
      `unexpected release version: ${version}`
    );
  }
});

test('closes every runtime import root without production clients or forbidden supports', () => {
  const files = closure([
    ...RUNTIME,
    ...FROZEN_MIGRATION_ENTRY_FILES.map(name => join(ROOT, 'src', name)),
    PILOT_ROLE_COMMAND,
  ]);
  assert.ok(files.has(join(ROOT, 'src/pilot-role-connection.ts')));
  for (const name of ['migration-frozen-corpus.support.ts', 'migration-corpus.support.ts']) {
    assert.ok(files.has(join(TEST, name)), `missing runtime dependency: ${name}`);
  }
  const forbiddenFiles = new Set([join(ROOT, 'src/index.ts'), join(ROOT, 'src/db.ts')]);
  for (const path of files) {
    const bytes = readFileSync(path);
    const text = bytes.toString('utf8');
    assertMigrationPhysicalLines(relative(ROOT, path), bytes, 150);
    assert.equal(forbiddenFiles.has(path), false, `production client reached: ${path}`);
    assert.doesNotMatch(text, /['"]@interdomestik\/database(?:\/db)?['"]/u);
    assert.doesNotMatch(text, /import\s*\{[^}]*\b(?:db|dbAdmin|dbRls)\b[^}]*\}\s*from/su);
    for (const specifier of specifiers(text)) {
      assert.doesNotMatch(
        specifier,
        /(?:migration-execution|admin-connection-preflight)\.support$/u
      );
      assert.equal(
        specifier === 'drizzle-orm' || specifier.startsWith('@supabase/'),
        false,
        `forbidden client import: ${path}`
      );
      const withoutPostgresTypes = text.replace(
        /import\s+type\s+[^;]+\s+from\s+['"]postgres['"];?/gu,
        ''
      );
      if (specifier === 'postgres' && /['"]postgres['"]/u.test(withoutPostgresTypes)) {
        assert.match(
          path,
          /(?:migration-runtime-role-(?:fixture|manifest)\.support|src\/admin-connection-preflight)\.ts$/u
        );
      }
    }
  }
});

test('refuses an unresolved dotted runtime import', () => {
  assert.throws(() => localFile(RUNTIME[2]!, './missing.support'), /unresolved runtime import/u);
});

test('allows no ungoverned consumer of the new runtime helpers', () => {
  const names = RUNTIME.slice(1).map(path => path.split('/').at(-1)!.replace(/\.ts$/u, ''));
  for (const path of typescriptFiles(REPO)) {
    const text = source(path);
    if (!ALLOWED.has(path)) {
      for (const name of names) assert.doesNotMatch(text, new RegExp(name, 'u'), path);
    }
    if (path !== ADMIN_PREFLIGHT) {
      assert.ok(
        specifiers(text).every(
          specifier => !/(?:^|\/)pilot-role-connection(?:\.ts)?$/u.test(specifier)
        ),
        `unexpected pilot role connection importer: ${path}`
      );
    }
  }
});
