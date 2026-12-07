import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { onTestFinished } from 'vitest';
import { withScratchDatabase } from '../../../../database/test/pg16/scratch-database';
import { quoteIdentifier, quoteSqlLiteral } from '../../../../database/test/rls-test-connection';

assert.ok(process.env.VITEST, 'Role audit fixture requires the test runner');

export type RoleAuditFixture = {
  owner: postgres.Sql;
  runtimeRole: string;
  grant: typeof import('../roles').grantUserRoleCore;
  revoke: typeof import('../roles').revokeUserRoleCore;
};

export async function withRoleAuditFixture(run: (fixture: RoleAuditFixture) => Promise<void>) {
  const fixture = Promise.resolve().then(() => createFixture(run));
  let completed = false;
  onTestFinished(async () => {
    if (!completed) await fixture;
  }, 0);
  try {
    await fixture;
  } finally {
    completed = true;
  }
}

async function createFixture(run: (fixture: RoleAuditFixture) => Promise<void>) {
  return withScratchDatabase(
    'role_audit',
    async (owner, maintenance, scratchUrl) => {
      const suffix = randomUUID().replaceAll('-', '');
      const runtimeRole = 'role_audit_' + suffix;
      const loginName = 'role_login_' + suffix;
      const role = quoteIdentifier(runtimeRole),
        login = quoteIdentifier(loginName);
      const password = randomUUID();
      await maintenance.unsafe(`create role ${role} nologin nosuperuser nobypassrls`);
      try {
        await maintenance.unsafe(
          `create role ${login} login noinherit nosuperuser nobypassrls password ${quoteSqlLiteral(password)}`
        );
        try {
          await maintenance.unsafe(`grant ${role} to ${login}`);
          // Minimal disposable tables mirror the columns actually touched by the unchanged role writers.
          await owner.unsafe(`
          create table public."user" (
            id text primary key, tenant_id text not null, role text not null,
            branch_id text, "updatedAt" timestamp not null default now()
          );
          create table public.user_roles (
            id text primary key, tenant_id text not null,
            user_id text not null references public."user"(id) on delete cascade,
            role text not null, branch_id text, created_at timestamp not null default now()
          );
          create table public.audit_log (
            id text primary key, tenant_id text not null,
            actor_id text not null references public."user"(id), actor_role text,
            action text not null, entity_type text not null, entity_id text,
            metadata jsonb not null default '{}', created_at timestamp default now()
          );
          insert into public."user" (id, tenant_id, role, branch_id) values
            ('actor-a','tenant-a','tenant_admin',null), ('target-a','tenant-a','member',null),
            ('target-b','tenant-b','member',null);
          grant usage on schema public to ${role};
          grant select, insert, update, delete on public."user", public.user_roles to ${role};
          grant select, insert on public.audit_log to ${role};
        `);
          for (const table of ['user', 'user_roles', 'audit_log']) {
            const name = quoteIdentifier(table);
            await owner.unsafe(`
            alter table public.${name} enable row level security;
            alter table public.${name} force row level security;
            create policy tenant_bound on public.${name} to ${role}
              using (tenant_id=current_setting('app.current_tenant_id',true))
              with check (tenant_id=current_setting('app.current_tenant_id',true));
          `);
          }
          const runtimeUrl = new URL(scratchUrl);
          runtimeUrl.username = loginName;
          runtimeUrl.password = password;
          const env = {
            DATABASE_URL: scratchUrl.toString(),
            DATABASE_URL_RLS: runtimeUrl.toString(),
            DB_RLS_ROLE: runtimeRole,
            DB_MAX_CONNECTIONS: '1',
          };
          const previous = Object.keys(env).map(key => [key, process.env[key]] as const);
          const pools = globalThis as typeof globalThis & {
            queryClientAdmin?: postgres.Sql;
            queryClientRls?: postgres.Sql;
          };
          assert.equal(
            pools.queryClientRls,
            undefined,
            'Import role writers only inside the fixture'
          );
          Object.assign(process.env, env);
          try {
            const { grantUserRoleCore: grant, revokeUserRoleCore: revoke } =
              await import('../roles');
            await run({ owner, runtimeRole, grant, revoke });
          } finally {
            const clients = [...new Set([pools.queryClientAdmin, pools.queryClientRls])];
            delete pools.queryClientAdmin;
            delete pools.queryClientRls;
            for (const [key, value] of previous) {
              if (value === undefined) delete process.env[key];
              else process.env[key] = value;
            }
            await Promise.all(clients.map(client => client?.end({ timeout: 5 })));
          }
        } finally {
          await maintenance.unsafe(`drop role ${login}`);
        }
      } finally {
        await owner.unsafe(`drop owned by ${role}`);
        await maintenance.unsafe(`drop role ${role}`);
      }
    },
    { requirePg16: true }
  );
}
