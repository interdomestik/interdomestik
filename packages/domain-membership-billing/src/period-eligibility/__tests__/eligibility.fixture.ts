import { resetClients } from '../../../../database/test/pool-proof.fixture';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { withDisposableClient } from '../../../../database/src/disposable-client';
import { withScratchDatabase } from '../../../../database/test/pg/scratch-database';
import { quoteIdentifier, quoteSqlLiteral } from '../../../../database/test/rls-test-connection';
import type { PeriodBinding } from '../types';

export { scratchServerMissing } from '../../../../database/test/pg/scratch-database';
export const tenantA = 'a0-tenant-a';
export const tenantB = 'a0-tenant-b';
export const at = new Date('2026-12-03T12:00:00Z');
export type Sql = postgres.Sql;

export async function withEligibilityDatabase(
  run: (fixture: {
    admin: Sql;
    runtime: Sql;
    roleName: string;
    seed: (binding: PeriodBinding) => Promise<void>;
  }) => Promise<void>,
  isolation: 'read committed' | 'repeatable read' = 'read committed'
) {
  return withScratchDatabase(
    'wp07_a0',
    async (admin, maintenance, scratchUrl) => {
      const suffix = randomUUID().replaceAll('-', '');
      const roleName = `a0_reader_${suffix}`;
      const loginName = `a0_login_${suffix}`;
      const role = quoteIdentifier(roleName);
      const login = quoteIdentifier(loginName);
      const password = randomUUID();
      await maintenance.unsafe(`create role ${role} nologin nosuperuser nobypassrls`);
      try {
        await maintenance.unsafe(
          `create role ${login} login noinherit nosuperuser nobypassrls password ${quoteSqlLiteral(password)}`
        );
        await maintenance.unsafe(`grant ${role} to ${login}`);
        await maintenance.unsafe(
          `alter role ${login} set default_transaction_isolation = ${quoteSqlLiteral(isolation)}`
        );
        try {
          await admin.unsafe(`
          create table a0_source (tenant_id text not null, root_id text not null,
            version text not null, revoked boolean not null default false,
            private_reference text not null default 'fixture-only-secret',
            primary key (tenant_id, root_id));
          create table a0_period (tenant_id text not null, period_id text not null,
            root_id text not null, binding jsonb not null,
            private_reference text not null default 'fixture-only-secret',
            primary key (tenant_id, period_id),
            foreign key (tenant_id, root_id) references a0_source (tenant_id, root_id));
          alter table a0_source enable row level security;
          alter table a0_source force row level security;
          alter table a0_period enable row level security;
          alter table a0_period force row level security;
          create policy a0_source_tenant on a0_source for select to ${role}
            using (tenant_id = current_setting('app.current_access_tenant_id', true)
              and tenant_id ~ '[^[:space:]]');
          create policy a0_period_tenant on a0_period for select to ${role}
            using (tenant_id = current_setting('app.current_access_tenant_id', true)
              and tenant_id ~ '[^[:space:]]');
          grant usage on schema public to ${role};
          grant select (tenant_id, root_id, version, revoked) on a0_source to ${role};
          grant select (tenant_id, period_id, root_id, binding) on a0_period to ${role};
        `);
          const runtimeUrl = new URL(scratchUrl);
          runtimeUrl.username = loginName;
          runtimeUrl.password = password;
          const env = {
            DATABASE_URL: scratchUrl.toString(),
            DATABASE_URL_RLS: runtimeUrl.toString(),
            DB_RLS_ROLE: roleName,
            DB_MAX_CONNECTIONS: '1',
          };
          const saved = Object.entries(env).map(([key]) => [key, process.env[key]] as const);
          const pools = globalThis as typeof globalThis & {
            queryClientAdmin?: Sql;
            queryClientRls?: Sql;
          };
          assert.equal(pools.queryClientRls, undefined, 'import the reader after fixture setup');
          Object.assign(process.env, env);
          try {
            await withDisposableClient(
              runtimeUrl.toString(),
              { applicationName: 'wp07_a0_reader', max: 4 },
              runtime =>
                run({
                  admin,
                  runtime,
                  roleName,
                  seed: async binding => {
                    await admin`insert into a0_source (tenant_id, root_id, version) values
                (${binding.tenantId}, ${binding.sourceRootId}, ${binding.sourceVersion}) on conflict do nothing`;
                    await admin`insert into a0_period (tenant_id, period_id, root_id, binding) values
                (${binding.tenantId}, ${binding.periodId}, ${binding.sourceRootId}, ${admin.json(binding)})`;
                    const [stored] = await admin`select jsonb_typeof(binding) as kind from a0_period
                  where tenant_id = ${binding.tenantId} and period_id = ${binding.periodId}`;
                    assert.equal(stored.kind, 'object');
                  },
                })
            );
          } finally {
            const clients = [pools.queryClientAdmin, pools.queryClientRls];
            await resetClients();
            for (const [key, value] of saved) {
              if (value === undefined) delete process.env[key];
              else process.env[key] = value;
            }
            await Promise.all([...new Set(clients)].map(client => client?.end({ timeout: 1 })));
          }
        } finally {
          await maintenance.unsafe(`drop role ${login}`);
        }
      } finally {
        await admin.unsafe(`drop owned by ${role}`);
        await maintenance.unsafe(`drop role ${role}`);
      }
    },
    { maxConnections: 4 }
  );
}
