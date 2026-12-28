import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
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

/** The measurement goes to the exact candidate's proof output, never to a file. */
function recordMeasurement(shape: Shape, tip: string, inventories: readonly OfficeInventory[]) {
  if (process.env.OFFICE_POSTURE_EVIDENCE !== '1') return;
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', args, { cwd: migrations, encoding: 'utf8' }).trim();
  for (const inventory of inventories) {
    const candidate = { sha: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain') !== '' };
    const recipe = shape === 'stock' ? [] : providerRoles.map(role => role.join(' '));
    console.log(`OFFICE_POSTURE ${JSON.stringify({ candidate, tip, recipe, ...inventory })}`);
  }
}

/** The whole journal on an empty scratch database, then the posture proof. */
async function proveScratch(client: ScratchClient, scratch: URL, major: 16 | 17, shape: Shape) {
  const tip = journalTip();
  await migrateJournalThrough(client, migrations, tip);
  await proveOfficePosture(client, scratch, major, inventories =>
    recordMeasurement(shape, tip, inventories)
  );
}

/**
 * One shape of one server major on a disposable cluster this proof owns alone. The server version
 * is checked before anything is created, and only roles this case added are dropped afterwards.
 */
export async function proveOfficePostureShape(major: 16 | 17, shape: Shape) {
  await withReleaseCatalogShape(process.env.DATABASE_URL, major, shape, (client, scratch) =>
    proveScratch(client, scratch, major, shape)
  );
}

export async function withReleaseCatalogShape(
  url: string | undefined,
  major: 16 | 17,
  shape: Shape,
  work: (client: ScratchClient, scratch: URL) => Promise<void>
) {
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
            client => work(client, scratch)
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
