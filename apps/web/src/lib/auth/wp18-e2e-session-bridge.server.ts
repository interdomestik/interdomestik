import 'server-only';

import type { auth } from '@/lib/auth';
import { releaseClass } from '@/lib/runtime-environment';
import { classifySeedTarget } from '@interdomestik/database/seed-target-classification';
import { connect } from 'node:net';
import { z } from 'zod';

// WP-18 fixture transport. The managed built app holds only the restricted runtime login, so its
// harness answers the two fixture reads that need identity privileges over a private Unix socket:
// one fresh Better Auth session for the request's own cookie, and that session's active tenant.
// It opens no database, issues no session and grants no import access.

export const MANAGED_RUNTIME_LOGIN = 'interdomestik_e2e_runtime';
const TIMEOUT_MS = 3_000;
const MAX_REPLY_BYTES = 16 * 1024;

type RequestSession = Awaited<ReturnType<typeof auth.api.getSession>>;

const nullableText = z.string().nullable();
const instant = z.iso.datetime().transform(value => new Date(value));
const sessionSchema = z.strictObject({
  session: z.strictObject({
    id: z.string().min(1),
    userId: z.string().min(1),
    createdAt: instant,
    updatedAt: instant,
    expiresAt: instant,
  }),
  user: z.strictObject({
    id: z.string().min(1),
    name: z.string(),
    email: z.string(),
    emailVerified: z.boolean(),
    createdAt: instant,
    updatedAt: instant,
    role: z.string().min(1),
    tenantId: z.string().min(1),
    branchId: nullableText,
    agentId: nullableText,
    memberNumber: nullableText,
    referralCode: nullableText,
    tenantClassificationPending: z.boolean(),
  }),
});
const replySchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('session'),
    run: z.uuid(),
    session: sessionSchema.nullable(),
  }),
  z.strictObject({ operation: z.literal('tenant'), run: z.uuid(), tenant: nullableText }),
]);
type Reply = z.output<typeof replySchema>;

const FORBIDDEN_SETTINGS = [
  'E2E_DATABASE_URL',
  'E2E_DATABASE_URL_RLS',
  'DB_RLS_ROLE',
  'PGUSER',
  'PGPASSWORD',
  'PGSERVICE',
];

/** The socket and run of an exactly managed runtime. Any other posture throws, never falls back. */
export function readManagedRuntime(env: Readonly<NodeJS.Dict<string>> = process.env) {
  const run = z.uuid().safeParse(env.WP18_MANAGED_RUN_ID);
  const socket = env.WP18_MANAGED_SOCKET ?? '';
  const admitted =
    releaseClass(env) === 'local-e2e' &&
    Boolean(env.DATABASE_URL) &&
    env.DATABASE_URL === env.DATABASE_URL_RLS &&
    env.REQUIRE_RLS_INTEGRATION === '1' &&
    FORBIDDEN_SETTINGS.every(name => !env[name]) &&
    classifySeedTarget(env).expected.rls.user === MANAGED_RUNTIME_LOGIN;
  if (!admitted || !run.success || !socket.startsWith('/')) {
    throw new Error('WP-18 managed runtime refused');
  }
  return { run: run.data, socket };
}

function exchange(socketPath: string, message: object): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const socket = connect(socketPath);
    const fail = () => {
      socket.destroy();
      reject(new Error('WP-18 fixture session transport failed'));
    };
    const deadline = setTimeout(fail, TIMEOUT_MS);
    socket.once('close', () => clearTimeout(deadline));
    socket.once('error', fail);
    socket.once('connect', () => socket.end(`${JSON.stringify(message)}\n`));
    socket.on('data', chunk => {
      size += chunk.byteLength;
      if (size > MAX_REPLY_BYTES) fail();
      else chunks.push(chunk);
    });
    socket.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

async function ask<O extends Reply['operation']>(
  operation: O,
  headers: Headers
): Promise<Extract<Reply, { operation: O }>> {
  const { run, socket } = readManagedRuntime();
  const reply = replySchema.parse(
    JSON.parse(
      await exchange(socket, {
        operation,
        run,
        host: headers.get('host') ?? '',
        cookie: headers.get('cookie') ?? '',
      })
    )
  );
  if (reply.run !== run || reply.operation !== operation) {
    throw new Error('WP-18 fixture session transport answered another request');
  }
  return reply as Extract<Reply, { operation: O }>;
}

/** Null unless the explicit managed flag is set; then every read uses the socket or fails closed. */
export function managedSessionBridge() {
  if (process.env.WP18_MANAGED_RUNTIME_ONLY !== '1') return null;
  return {
    async session(headers: Headers): Promise<RequestSession> {
      const { session: found } = await ask('session', headers);
      if (!found) return null;
      // Better Auth types its nullable additional fields as text; the parsed values keep their null.
      const user = found.user as NonNullable<RequestSession>['user'];
      // The bearer value never leaves the browser and the harness, so the app sees it as empty.
      return { user, session: { ...found.session, token: '' } };
    },
    async activeTenant(headers: Headers): Promise<string | null> {
      return (await ask('tenant', headers)).tenant;
    },
  };
}
