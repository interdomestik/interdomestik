// A scratch database on a disposable server is created and
// dropped inside the admin client's lifetime, with the scratch client closed before the drop. Both
// clients come from the guarded factory, which refuses every server that is not loopback or the
// confirmed CI container before it constructs a driver (R-13).
import { randomBytes } from 'node:crypto';
import {
  type DisposableClient,
  withDisposableCleanup,
  withDisposableClient,
} from '../../src/disposable-client';
import { RELEASE_PROOF_POSTGRES_VERSION } from '../../src/release-postgres-version';
import { assertDisposableTarget } from '../../src/seed-target-guard';
import { quoteIdentifier } from '../rls-test-connection';

export type ScratchClient = DisposableClient;
export { migrateJournal } from './journal-migrator';

/** Why the suite must skip; undefined with a server; throws when the run requires one. */
export function scratchServerMissing(
  requiredBy: string,
  adminUrl = process.env.DATABASE_URL
): string | undefined {
  if (adminUrl) return undefined; // an admin URL of a loopback or CI-container server
  if (process.env[requiredBy] === '1')
    throw new Error(`DATABASE_URL is required when ${requiredBy}=1`);
  return 'DATABASE_URL names no disposable server';
}

async function requireReleaseProofVersion(admin: ScratchClient) {
  const [server] = await admin`SHOW server_version_num`;
  if (server?.server_version_num !== String(RELEASE_PROOF_POSTGRES_VERSION))
    throw new Error('Scratch test requires PostgreSQL 17.12');
}

export async function withScratchDatabase<T>(
  prefix: string,
  work: (client: ScratchClient, maintenance: ScratchClient, scratchUrl: URL) => Promise<T>,
  {
    adminUrl = process.env.DATABASE_URL ?? '',
    beforeCreate,
    loopbackOnly,
    maxConnections,
    owner,
    template,
  }: {
    adminUrl?: string;
    /** Read-only preflight on the guarded maintenance connection. */
    beforeCreate?: (maintenance: ScratchClient) => Promise<void>;
    loopbackOnly?: boolean;
    maxConnections?: number;
    owner?: string;
    template?: ScratchDatabaseIdentity;
  } = {}
): Promise<T> {
  if (loopbackOnly) {
    // Without CI confirmation the target guard admits only loopback.
    const { PGHOST, PGHOSTADDR, PGUSER, PGUSERNAME } = process.env;
    assertDisposableTarget({ DATABASE_URL: adminUrl, PGHOST, PGHOSTADDR, PGUSER, PGUSERNAME });
  }
  const name = `${prefix}_${randomBytes(6).toString('hex')}`;
  return withDisposableClient(adminUrl, { applicationName: 'wp04_scratch_admin' }, async admin => {
    await requireReleaseProofVersion(admin);
    const scratchUrl = new URL(adminUrl);
    scratchUrl.pathname = `/${name}`;
    if (beforeCreate) await beforeCreate(admin);
    return withCreatedScratchDatabase(
      admin,
      name,
      () =>
        withDisposableClient(
          scratchUrl.toString(),
          { applicationName: 'wp04_scratch', max: maxConnections },
          client => work(client, admin, scratchUrl)
        ),
      owner,
      template
    );
  });
}

export type ScratchDatabaseIdentity = Readonly<{ oid: string; name: string; owner: string }>;

function scratchIdentifier(name: string): string {
  if (name.length > 63 || !/^[a-z][a-z0-9_]*_[0-9a-f]{12}$/u.test(name)) {
    throw new Error(
      'Invalid scratch database identifier (expected a generated name of up to 63 ASCII bytes)'
    );
  }
  return quoteIdentifier(name);
}

export async function withScratchDatabaseTemplate<T>(
  prefix: string,
  prepare: (client: ScratchClient) => Promise<void>,
  work: (identity: ScratchDatabaseIdentity) => Promise<T>
): Promise<T> {
  const adminUrl = process.env.DATABASE_URL ?? '';
  const name = `${prefix}_${randomBytes(6).toString('hex')}`;
  return withDisposableClient(adminUrl, { applicationName: 'wp04_template_admin' }, async admin => {
    await requireReleaseProofVersion(admin);
    const url = new URL(adminUrl);
    url.pathname = `/${name}`;
    return withCreatedScratchDatabase(admin, name, async identity => {
      await withDisposableClient(
        url.toString(),
        { applicationName: 'wp04_template_prepare' },
        prepare
      );
      await admin.unsafe(`alter database ${scratchIdentifier(name)} allow_connections false`);
      return work(identity);
    });
  });
}

/** Give a test runner the prepared value and let its teardown join all owned cleanup. */
export async function openScratchFixture<T>(
  hold: (work: (fixture: T) => Promise<void>) => Promise<void>
): Promise<{ fixture: T; dispose: () => Promise<void> }> {
  let release!: () => void;
  const lifetime = new Promise<void>(resolve => {
    release = resolve;
  });
  let task!: Promise<void>;
  const fixture = await new Promise<T>((ready, failed) => {
    task = hold(async value => {
      ready(value);
      await lifetime;
    });
    void task.catch(failed);
  });
  return {
    fixture,
    async dispose() {
      release();
      await task;
    },
  };
}

async function readScratchIdentity(admin: Pick<ScratchClient, 'unsafe'>, name: string) {
  const [identity] = await admin.unsafe<(ScratchDatabaseIdentity & { sealed: boolean })[]>(
    `select oid::text as oid, datname as name, datdba::text as owner, not datallowconn as sealed
     from pg_catalog.pg_database where datname = $1`,
    [name]
  );
  return identity;
}

async function templateClause(
  admin: Pick<ScratchClient, 'unsafe'>,
  template: ScratchDatabaseIdentity | undefined
): Promise<string> {
  if (!template) return '';
  const identifier = scratchIdentifier(template.name);
  const current = await readScratchIdentity(admin, template.name);
  if (!current?.sealed || current.oid !== template.oid || current.owner !== template.owner) {
    throw new Error('Scratch template identity changed');
  }
  return ` template ${identifier}`;
}

export async function withCreatedScratchDatabase<T>(
  admin: Pick<ScratchClient, 'unsafe'>,
  name: string,
  work: (identity: ScratchDatabaseIdentity) => Promise<T>,
  owner?: string,
  template?: ScratchDatabaseIdentity
): Promise<T> {
  const identifier = scratchIdentifier(name);
  const ownerClause = owner ? ` owner ${quoteIdentifier(owner)}` : '';
  const fromTemplate = await templateClause(admin, template);
  await admin.unsafe(`create database ${identifier}${ownerClause}${fromTemplate}`);
  const created = await readScratchIdentity(admin, name);
  if (created?.name !== name) {
    throw new Error(`Cannot record identity of scratch database ${identifier} after creation`);
  }

  return withDisposableCleanup(
    () => work(created),
    async () => {
      const [current] = await admin.unsafe<Pick<ScratchDatabaseIdentity, 'name' | 'owner'>[]>(
        `select datname as name, datdba::text as owner
         from pg_catalog.pg_database where oid = $1::oid`,
        [created.oid]
      );
      if (!current) {
        throw new Error(
          `Refusing to drop scratch database ${identifier}: OID ${created.oid} is missing`
        );
      }
      if (current.name !== created.name || current.owner !== created.owner) {
        throw new Error(
          `Refusing to drop scratch database ${identifier}: name or owner changed for OID ${created.oid}`
        );
      }
      await admin.unsafe(`drop database ${identifier} with (force)`);
    },
    'Scratch database work and teardown both failed'
  );
}
