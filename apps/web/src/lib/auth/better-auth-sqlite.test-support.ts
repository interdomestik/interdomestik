import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { DatabaseSync } from 'node:sqlite';

import { authRequestAuthority } from './auth-request-authority';
import { databaseHooks } from './hooks';
import { buildAuthProviders } from './providers';
import { userSchemaConfig } from './schema';

/**
 * Better Auth 1.7 on two local stores, without PostgreSQL: the memory adapter, and the Drizzle
 * adapter (non-transactional, as the app configures it) over an in-memory SQLite database. Both
 * carry the app's providers (with the reset-completion plugin), request authority and hooks.
 * Callers mock `next/server`, the member-number hooks, `../email` and the recovery store.
 */
export const ORIGIN = 'http://ida.localhost:3000';
export const PASSWORD = 'Original-Passw0rd!';
export const NEW_PASSWORD = 'Replaced-Passw0rd!';
export type StoreKind = 'memory' | 'drizzle-sqlite';

const time = (name: string) => integer(name, { mode: 'timestamp_ms' });
export const sqliteSchema = {
  user: sqliteTable('user', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: integer('emailVerified', { mode: 'boolean' }).notNull(),
    image: text('image'),
    createdAt: time('createdAt').notNull(),
    updatedAt: time('updatedAt').notNull(),
    tenantId: text('tenant_id'),
    branchId: text('branch_id'),
    role: text('role').notNull().default('member'),
    memberNumber: text('member_number'),
    tenantClassificationPending: integer('tenant_classification_pending', { mode: 'boolean' })
      .notNull()
      .default(false),
    agentId: text('agent_id'),
    referralCode: text('referral_code'),
  }),
  session: sqliteTable('session', {
    id: text('id').primaryKey(),
    expiresAt: time('expiresAt').notNull(),
    token: text('token').notNull().unique(),
    createdAt: time('createdAt').notNull(),
    updatedAt: time('updatedAt').notNull(),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    userId: text('userId').notNull(),
  }),
  account: sqliteTable('account', {
    id: text('id').primaryKey(),
    accountId: text('accountId').notNull(),
    providerId: text('providerId').notNull(),
    userId: text('userId').notNull(),
    accessToken: text('accessToken'),
    refreshToken: text('refreshToken'),
    idToken: text('idToken'),
    accessTokenExpiresAt: time('accessTokenExpiresAt'),
    refreshTokenExpiresAt: time('refreshTokenExpiresAt'),
    scope: text('scope'),
    password: text('password'),
    createdAt: time('createdAt').notNull(),
    updatedAt: time('updatedAt').notNull(),
  }),
  verification: sqliteTable('verification', {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: time('expiresAt').notNull(),
    createdAt: time('createdAt').notNull(),
    updatedAt: time('updatedAt').notNull(),
  }),
};

const DDL = `
create table "user" (id text primary key, name text not null, email text not null unique,
  "emailVerified" integer not null, image text, "createdAt" integer not null,
  "updatedAt" integer not null, tenant_id text, branch_id text, role text not null default 'member',
  member_number text, tenant_classification_pending integer not null default 0, agent_id text,
  referral_code text);
create table "session" (id text primary key, "expiresAt" integer not null, token text not null unique,
  "createdAt" integer not null, "updatedAt" integer not null, "ipAddress" text, "userAgent" text,
  "userId" text not null);
create table "account" (id text primary key, "accountId" text not null, "providerId" text not null,
  "userId" text not null, "accessToken" text, "refreshToken" text, "idToken" text,
  "accessTokenExpiresAt" integer, "refreshTokenExpiresAt" integer, scope text, password text,
  "createdAt" integer not null, "updatedAt" integer not null);
create table "verification" (id text primary key, identifier text not null, value text not null,
  "expiresAt" integer not null, "createdAt" integer not null, "updatedAt" integer not null);
`;

function sqliteDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(DDL);
  const db = drizzle(
    (sql, params, method) => {
      const statement = sqlite.prepare(sql);
      if (method === 'run') {
        statement.run(...params);
        return Promise.resolve({ rows: [] });
      }
      statement.setReturnArrays(true);
      if (method === 'get')
        return Promise.resolve({ rows: (statement.get(...params) ?? []) as unknown[] });
      return Promise.resolve({ rows: statement.all(...params) as unknown[] });
    },
    { schema: sqliteSchema }
  );
  return { sqlite, db };
}

export type LocalAuthOptions = {
  store: StoreKind;
  env?: NonNullable<Parameters<typeof buildAuthProviders>[0]>;
  databaseHooks?: BetterAuthOptions['databaseHooks'];
  rateLimit?: BetterAuthOptions['rateLimit'];
  baseURL?: BetterAuthOptions['baseURL'];
  trustedOrigins?: BetterAuthOptions['trustedOrigins'];
  /** Drops the app plugins' `init` (the post-write session revoke), to show the bare library. */
  withoutPluginInit?: boolean;
};

export function localAuth(options: LocalAuthOptions) {
  const providers = buildAuthProviders(
    options.env ?? { GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret' }
  );
  const plugins = options.withoutPluginInit
    ? providers.plugins.map(({ init: _init, ...plugin }) => plugin)
    : providers.plugins;
  const sqlite = options.store === 'drizzle-sqlite' ? sqliteDatabase() : null;
  const memory = { user: [], session: [], account: [], verification: [] };
  const auth = betterAuth({
    baseURL: options.baseURL ?? ORIGIN,
    trustedOrigins: options.trustedOrigins,
    secret: 'ida-better-auth-local-contract-secret-32-bytes',
    database: sqlite
      ? drizzleAdapter(sqlite.db, { provider: 'sqlite', schema: sqliteSchema })
      : memoryAdapter(memory),
    rateLimit: options.rateLimit ?? { enabled: false },
    hooks: { before: authRequestAuthority },
    databaseHooks: { ...databaseHooks, ...options.databaseHooks },
    user: {
      ...userSchemaConfig,
      additionalFields: Object.fromEntries(
        Object.entries(userSchemaConfig.additionalFields).map(([key, field]) => [
          key,
          { ...field, required: false as const },
        ])
      ),
    },
    ...providers,
    plugins,
  });
  return { auth, providers, sqlite: sqlite?.sqlite ?? null, db: sqlite?.db ?? null };
}
export type LocalAuth = ReturnType<typeof localAuth>['auth'];

export function post(auth: LocalAuth, path: string, body: object, headers: HeadersInit = {}) {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: 'POST',
      headers: {
        host: 'ida.localhost:3000',
        origin: ORIGIN,
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.9',
        ...headers,
      },
      body: JSON.stringify(body),
    })
  );
}

export function cookieOf(response: Response) {
  return response.headers
    .getSetCookie()
    .map(value => value.split(';', 1)[0])
    .join('; ');
}

export async function sessionUserId(auth: LocalAuth, cookie: string) {
  const session = await auth.api.getSession({
    headers: new Headers({ cookie }),
    query: { disableCookieCache: true, disableRefresh: true },
  });
  return session?.user.id ?? null;
}

/** A verified member with a credential password; `accountId` picks the credential key. */
export async function seedMember(
  auth: LocalAuth,
  email: string,
  accountId: (userId: string) => string = id => id
) {
  const context = await auth.$context;
  const user = await context.adapter.create<{ id: string }>({
    model: 'user',
    data: { email, name: 'Member', emailVerified: true, role: 'member', tenantId: 'tenant_ks' },
  });
  await context.internalAdapter.createAccount({
    userId: user.id,
    providerId: 'credential',
    accountId: accountId(user.id),
    password: await context.password.hash(PASSWORD),
  });
  return user.id;
}

export async function signIn(auth: LocalAuth, email: string, password: string) {
  const response = await post(auth, '/sign-in/email', { email, password });
  return response.ok ? cookieOf(response) : null;
}
