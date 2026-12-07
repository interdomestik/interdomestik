import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type postgres from 'postgres';
import { it, onTestFinished } from 'vitest';
import {
  openDisposableClient,
  withDisposableCleanup,
} from '../../../../../database/src/disposable-client';
import { withScratchDatabase } from '../../../../../database/test/pg/scratch-database';
import { quoteIdentifier, quoteSqlLiteral } from '../../../../../database/test/rls-test-connection';
import { installJuristWriterSchema } from './writer-schema.test-support';
import { installJuristSchema } from './schema.test-support';
import { ids, seedJuristCases } from './data.test-support';
import { createJuristReader, type JuristHooks } from './reader.test-support';

export type JuristFixture = {
  admin: postgres.Sql;
  runtime: postgres.Sql;
  otherRuntime: postgres.Sql;
  writer: postgres.Sql;
  writerLogin: string;
  projector: string;
  login: string;
  reader: ReturnType<typeof createJuristReader>;
  otherReader: ReturnType<typeof createJuristReader>;
  createReader: (
    options?: JuristHooks & { now?: () => number }
  ) => ReturnType<typeof createJuristReader>;
};

type FixtureOptions = { metadataOverflow?: boolean; unicodeReferences?: boolean };
// Several real projection reads exceeded Vitest's 5 s case budget on Z620.
const JURIST_CASE_TIMEOUT_MS = 45_000;
const FIXTURE_DRAIN_BUDGET_MS = 60_000;

export function juristRlsTest(name: string, work: () => Promise<void>): void {
  it.runIf(process.env.MESSAGE_RLS_INTEGRATION === '1')(
    name,
    { timeout: JURIST_CASE_TIMEOUT_MS },
    work
  );
}

export async function withJuristFixture(
  work: (fixture: JuristFixture) => Promise<void>,
  options: FixtureOptions = {}
) {
  const fixture = Promise.resolve().then(() => runJuristFixture(work, options));
  let complete = false;
  // Vitest times out the outer await, not its operation. Join the same setup/work/cleanup
  // promise, including scratch DB removal, before it can advance to another case.
  onTestFinished(async () => {
    if (complete) return;
    const started = performance.now();
    await fixture;
    if (performance.now() - started >= FIXTURE_DRAIN_BUDGET_MS) {
      throw new Error('D1 fixture exceeded its teardown budget');
    }
    // No second hook deadline may abandon live fixture roles. A stuck join belongs to
    // the outer runner watchdog, never to a subsequent test.
  }, 0);
  try {
    await fixture;
  } finally {
    complete = true;
  }
}

async function runJuristFixture(
  work: (fixture: JuristFixture) => Promise<void>,
  options: FixtureOptions
) {
  assert.ok(
    process.env.VITEST || process.env.NODE_TEST_CONTEXT,
    'D1 fixture requires a test runner'
  );
  await withScratchDatabase(
    'd1_jurist',
    async (admin, maintenance, scratchUrl) => {
      const suffix = randomBytes(8).toString('hex');
      const projector = `d1_projection_${suffix}`;
      const login = `d1_reader_${suffix}`;
      const writerLogin = `d1_writer_${suffix}`;
      const otherLogin = `d1_other_${suffix}`;
      const passwords = new Map(
        [login, otherLogin, writerLogin].map(name => [name, randomBytes(24).toString('hex')])
      );
      const created: string[] = [];
      let runtime: postgres.Sql | undefined;
      let otherRuntime: postgres.Sql | undefined;
      let writer: postgres.Sql | undefined;
      return withDisposableCleanup(
        async () => {
          for (const [name, canLogin] of [
            [projector, false],
            [login, true],
            [otherLogin, true],
            [writerLogin, true],
          ] as const) {
            await maintenance.unsafe(`create role ${quoteIdentifier(name)} ${canLogin ? 'login' : 'nologin'}
          noinherit nosuperuser nobypassrls nocreatedb nocreaterole noreplication
          ${canLogin ? `password ${quoteSqlLiteral(passwords.get(name)!)}` : ''}`);
            created.push(name);
          }
          await installJuristSchema(admin, projector, login);
          await installJuristWriterSchema(admin, writerLogin);
          await admin`insert into d1_writer_principals values (${writerLogin}::regrole::oid,${ids.tenant})`;
          await admin.unsafe(`grant usage on schema public to ${quoteIdentifier(otherLogin)};
        grant select on d1_case_projection,d1_correspondence_projection to ${quoteIdentifier(otherLogin)}`);
          await admin`insert into d1_principals values
        (${login}::regrole::oid,${ids.tenant},${ids.jurist},${ids.branch},'legal',true),
        (${otherLogin}::regrole::oid,${ids.tenant},${ids.otherJurist},${ids.branch},'legal',true)`;
          await seedJuristCases(
            admin,
            options.metadataOverflow ?? false,
            options.unicodeReferences ?? false
          );
          const openRole = (name: string) => {
            const url = new URL(scratchUrl);
            url.username = name;
            const password = passwords.get(name);
            assert.ok(password, 'D1 role must have an independent fixture credential');
            url.password = password;
            return openDisposableClient(url.toString(), {
              applicationName: 'd1_jurist_projection',
              max: 4,
            });
          };
          runtime = openRole(login);
          otherRuntime = openRole(otherLogin);
          writer = openRole(writerLogin);
          const boundRuntime = runtime;
          const createReader = (options: JuristHooks & { now?: () => number } = {}) =>
            createJuristReader(
              boundRuntime,
              { tenantId: ids.tenant, principalId: ids.jurist },
              options
            );
          await work({
            admin,
            runtime,
            otherRuntime,
            writer,
            writerLogin,
            projector,
            login,
            createReader,
            reader: createReader(),
            otherReader: createJuristReader(otherRuntime, {
              tenantId: ids.tenant,
              principalId: ids.otherJurist,
            }),
          });
        },
        async () => {
          const failures: unknown[] = [];
          const collect = async (cleanup: () => PromiseLike<unknown>) => {
            try {
              await cleanup();
            } catch (error) {
              failures.push(error);
            }
          };
          await collect(() => runtime?.end({ timeout: 5 }) ?? Promise.resolve());
          await collect(() => otherRuntime?.end({ timeout: 5 }) ?? Promise.resolve());
          await collect(() => writer?.end({ timeout: 5 }) ?? Promise.resolve());
          await collect(() =>
            admin.unsafe('drop view if exists d1_correspondence_projection,d1_case_projection')
          );
          for (const role of created.reverse()) {
            await collect(() => admin.unsafe(`drop owned by ${quoteIdentifier(role)}`));
            await collect(() => maintenance.unsafe(`drop role ${quoteIdentifier(role)}`));
          }
          if (failures.length) throw new AggregateError(failures, 'D1 fixture cleanup failed');
        },
        'D1 proof and cleanup both failed'
      );
    },
    {
      maxConnections: 4,
      beforeCreate: async admin => {
        const [{ version }] = await admin`select current_setting('server_version_num') as version`;
        assert.equal(version, '170012', 'D1 proof requires PostgreSQL 17.12 before fixture writes');
      },
    }
  );
}
