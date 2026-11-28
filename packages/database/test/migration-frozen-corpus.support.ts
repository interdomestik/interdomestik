import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, mkdtemp, readdir, realpath, rm, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

import { makeTempCorpus } from './migration-corpus.support';

type FrozenMigrationModules = Readonly<{
  corpus: typeof import('../src/migration-corpus-capability');
  callback: typeof import('../src/migration-callback-plan');
  callbackCapability: Pick<
    typeof import('../src/migration-callback-plan-capability'),
    'readMigrationCallbackPlanState'
  >;
  execution: typeof import('../src/migration-execution-kernel');
  inspection: typeof import('../src/migration-ledger-inspection');
  root: string;
}>;

const MODULES = Object.freeze({
  corpus: 'migration-corpus-capability.ts',
  callback: 'migration-callback-plan.ts',
  callbackCapability: 'migration-callback-plan-capability.ts',
  execution: 'migration-execution-kernel.ts',
  inspection: 'migration-ledger-inspection.ts',
});
export const FROZEN_MIGRATION_ENTRY_FILES = Object.freeze(Object.values(MODULES));
const SOURCE = fileURLToPath(new URL('../src/', import.meta.url));
const requireFromHere = createRequire(import.meta.url);
let fixture: Promise<FrozenMigrationModules> | undefined;
let directory: string | undefined;

after(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function prepareFrozenMigrationModules(): Promise<FrozenMigrationModules> {
  directory = await realpath(await mkdtemp(join(tmpdir(), 'ida-migration-package-')));
  const src = join(directory, 'src');
  const dependencies = join(directory, 'node_modules');
  const root = join(directory, 'drizzle');
  const fixture = await makeTempCorpus();
  try {
    await mkdir(src);
    await mkdir(dependencies);
    await cp(fixture.root, root, { recursive: true });
    await symlink(
      dirname(requireFromHere.resolve('drizzle-orm/migrator')),
      join(dependencies, 'drizzle-orm'),
      'dir'
    );
    const files = (await readdir(SOURCE)).filter(name =>
      /^migration-(?:corpus|callback|execution|ledger)-[\w-]+\.ts$/u.test(name)
    );
    await Promise.all(files.map(name => copyFile(join(SOURCE, name), join(src, name))));
  } finally {
    await fixture.cleanup();
  }
  // The unmodified modules resolve ../drizzle from this layout and share their private capability
  // state across verification, plan construction, inspection, and execution-time rescans.
  const { readMigrationCallbackPlanState }: FrozenMigrationModules['callbackCapability'] =
    requireFromHere(join(src, MODULES.callbackCapability));
  return Object.freeze({
    corpus: requireFromHere(join(src, MODULES.corpus)),
    callback: requireFromHere(join(src, MODULES.callback)),
    callbackCapability: Object.freeze({ readMigrationCallbackPlanState }),
    execution: requireFromHere(join(src, MODULES.execution)),
    inspection: requireFromHere(join(src, MODULES.inspection)),
    root,
  });
}

// The reviewed 0095 pins added two lines to this frozen validator. Every changed byte restores the normal cap.
const FROZEN_VALIDATOR_SHA256 = 'e0954f081626c6721ad3a0ca0e9e0c6acfb25fafa3f8ccdb71aea94e7f3df2d1';

export function assertMigrationPhysicalLines(path: string, bytes: Buffer, normalCap: number): void {
  const lines = bytes.toString('utf8').split(/\r?\n/u).length - 1;
  const isFrozenValidator =
    path === 'src/migration-corpus-validator.ts' &&
    lines === 151 &&
    createHash('sha256').update(bytes).digest('hex') === FROZEN_VALIDATOR_SHA256;
  const cap = isFrozenValidator ? 151 : normalCap;
  assert.ok(lines <= cap, `${path}: ${lines} > ${cap}`);
}

export function frozenMigrationModules(): Promise<FrozenMigrationModules> {
  fixture ??= prepareFrozenMigrationModules();
  return fixture;
}
