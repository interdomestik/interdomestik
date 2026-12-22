import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { withDisposableCleanup, withDisposableClient } from '../../src/disposable-client';
import { runSequentially } from '../in-order';
import { migrateJournalThrough } from '../journal-prefix.support';
import { proveOfficePosture, type OfficeInventory } from '../office-posture.fixture';
import { quoteIdentifier } from '../rls-test-connection';
import { withCreatedScratchDatabase, type ScratchClient } from './scratch-database';

export const officeShapes = ['stock', 'supabaseShaped'] as const;
type Shape = (typeof officeShapes)[number];

const migrations = fileURLToPath(new URL('../../drizzle/', import.meta.url));
// The reviewed provider roles, exactly as the release K1 lane shapes its cluster.
const providerRoles = [
  ['anon', 'NOLOGIN NOSUPERUSER NOBYPASSRLS'],
  ['authenticated', 'NOLOGIN NOSUPERUSER NOBYPASSRLS'],
  ['service_role', 'NOLOGIN NOSUPERUSER BYPASSRLS'],
] as const;

function journalTip() {
  const journal = JSON.parse(readFileSync(join(migrations, 'meta/_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  const tip = journal.entries.at(-1)?.tag;
  assert.ok(tip, 'the candidate journal has a tip');
  return tip;
}

const clusterRoles = async (admin: ScratchClient) =>
  (
    await admin<{ name: string }[]>`SELECT rolname::text AS name FROM pg_catalog.pg_roles
      WHERE rolname::text ~ '^interdomestik_' OR rolname IN ('anon', 'authenticated', 'service_role')
      ORDER BY rolname`
  ).map(({ name }) => name);

/** The measurement stays with the exact candidate's proof output, never in the repository. */
function recordMeasurement(shape: Shape, tip: string, inventories: readonly OfficeInventory[]) {
  const directory = process.env.OFFICE_POSTURE_EVIDENCE_DIR;
  if (!directory) return;
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', args, { cwd: migrations, encoding: 'utf8' }).trim();
  mkdirSync(directory, { recursive: true });
  for (const inventory of inventories) {
    const candidate = { sha: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain') !== '' };
    const recipe = shape === 'stock' ? [] : providerRoles.map(role => role.join(' '));
    const name = `${inventory.cluster.replace('/', '-')}-${inventory.capability}.json`;
    writeFileSync(
      join(directory, name),
      `${JSON.stringify({ candidate, tip, recipe, ...inventory }, null, 2)}\n`,
      { flag: 'wx' }
    );
  }
}

/**
 * One shape of one server major on a disposable cluster this proof owns alone. The server version
 * is checked before anything is created, and only roles this case added are dropped afterwards.
 */
export async function proveOfficePostureShape(major: 16 | 17, shape: Shape) {
  const url = process.env.DATABASE_URL;
  assert.ok(url, `DATABASE_URL must name the disposable PostgreSQL ${major} superuser endpoint`);
  await withDisposableClient(url, { applicationName: 'office_posture_cluster' }, async admin => {
    const [server] = await admin<{ version: number }[]>`
      SELECT current_setting('server_version_num')::int AS version`;
    const admitted =
      major === 16
        ? server!.version >= 160000 && server!.version < 170000
        : server!.version === 170012;
    assert.ok(admitted, `the PG${major} posture proof refuses server ${server?.version}`);
    const before = await clusterRoles(admin);
    for (const [role] of providerRoles)
      assert.ok(!before.includes(role), `the ${shape} cell needs a cluster without ${role}`);
    await withDisposableCleanup(
      async () => {
        if (shape === 'supabaseShaped')
          await runSequentially(providerRoles, async ([role, attributes]) => {
            await admin.unsafe(`CREATE ROLE ${quoteIdentifier(role)} ${attributes}`);
          });
        const name = `office_posture_${randomBytes(6).toString('hex')}`;
        await withCreatedScratchDatabase(admin, name, async () => {
          const scratch = new URL(url);
          scratch.pathname = `/${name}`;
          await withDisposableClient(
            scratch.href,
            { applicationName: 'office_posture_scratch' },
            async client => {
              const tip = journalTip();
              await migrateJournalThrough(client, migrations, tip);
              await proveOfficePosture(client, scratch, major, inventories =>
                recordMeasurement(shape, tip, inventories)
              );
            }
          );
        });
      },
      async () => {
        const added = (await clusterRoles(admin)).filter(role => !before.includes(role));
        await runSequentially(added, async role => {
          await admin.unsafe(`DROP ROLE ${quoteIdentifier(role)}`);
        });
      },
      'Office posture proof and role cleanup both failed'
    );
  });
}
