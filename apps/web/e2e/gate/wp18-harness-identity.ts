import { chmodSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import path from 'node:path';
import {
  signIn,
  type FixtureActor,
  type SeededPopulation,
} from '../../src/actions/member-import/wp18-action.fixture';

// Identity side of the managed WP-18 harness: real sign-ins and the two fixed fixture reads.

const SIGNED_IN: readonly FixtureActor[] = ['staff', 'peer', 'direct', 'idle', 'agent', 'decider'];

/** One JSON line in, one JSON reply out. A refused or malformed request gets no answer at all. */
export function serve(
  socketPath: string,
  answer: (request: Record<string, unknown>) => Promise<object | null>
): Promise<Server> {
  const server = createServer({ allowHalfOpen: true }, socket => {
    let text = '';
    socket.setTimeout(5_000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.on('data', chunk => {
      text += chunk.toString('utf8');
      if (text.length > 16 * 1024) socket.destroy();
    });
    socket.on('end', () => {
      void Promise.resolve()
        .then(() => answer(JSON.parse(text)))
        .then(reply => (reply ? socket.end(JSON.stringify(reply)) : socket.destroy()))
        .catch(() => socket.destroy());
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => {
      chmodSync(socketPath, 0o600);
      resolve(server);
    });
  });
}

type Identity = Awaited<ReturnType<typeof loadIdentity>>;
/** The app's own Better Auth and active-tenant adapters, bound to the harness connection. */
export async function loadIdentity() {
  const { auth } = await import('../../src/lib/auth');
  const { readActiveTenantId } = await import('@interdomestik/database');
  return { auth, readActiveTenantId };
}

export async function fixtureSession(
  { auth }: Identity,
  populations: readonly SeededPopulation[],
  host: string,
  cookie: string
) {
  const found = await auth.api.getSession({
    headers: new Headers({ host, cookie }),
    query: { disableCookieCache: true, disableRefresh: true },
  });
  const known = populations.some(population =>
    SIGNED_IN.some(actor => population.actorId(actor) === found?.user.id)
  );
  if (!found || !known) return null;
  const { session, user } = found;
  return {
    session: {
      id: session.id,
      userId: session.userId,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      expiresAt: session.expiresAt,
    },
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      role: user.role,
      tenantId: user.tenantId,
      branchId: user.branchId ?? null,
      agentId: user.agentId ?? null,
      memberNumber: user.memberNumber ?? null,
      referralCode: user.referralCode ?? null,
      tenantClassificationPending: user.tenantClassificationPending ?? false,
    },
  };
}

export async function writeStates(
  identity: Identity,
  directory: string,
  origin: string,
  population: SeededPopulation,
  tenant: string
) {
  for (const actor of SIGNED_IN) {
    const header = await signIn(
      identity.auth,
      population.email(actor),
      population.password,
      origin
    );
    const cookies = header.split('; ').map(pair => {
      const split = pair.indexOf('=');
      return {
        name: pair.slice(0, split),
        value: pair.slice(split + 1),
        domain: `${tenant}.127.0.0.1.nip.io`,
        path: '/',
        expires: -1,
        httpOnly: true,
        secure: false,
        sameSite: 'Lax' as const,
      };
    });
    const file = path.join(directory, `${tenant}-${actor}.json`);
    writeFileSync(file, JSON.stringify({ cookies, origins: [] }), { mode: 0o600 });
  }
}
