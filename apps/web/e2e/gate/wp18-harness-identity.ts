import { chmodSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { createServer, type Server } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runSequentially } from '../../../../packages/database/test/in-order';
import {
  signIn,
  type FixtureActor,
  type SeededPopulation,
} from '../../src/actions/member-import/__tests__/wp18-action.fixture';

// Sign-in and observation side of the managed WP-18 harness. The app reads its own sessions; this
// process only signs the fixture actors in and answers the test runner.

const SIGNED_IN: readonly FixtureActor[] = [
  'staff',
  'peer',
  'broker',
  'direct',
  'idle',
  'agent',
  'decider',
];

/**
 * `server-only` is no installed package: Next resolves the name inside its bundler. Outside it, this
 * process maps exactly that name to the empty module Next ships for server code.
 */
function resolveServerOnly() {
  const empty = pathToFileURL(require.resolve('next/dist/compiled/server-only/empty.js')).href;
  registerHooks({
    resolve: (specifier, context, next) =>
      specifier === 'server-only' ? { url: empty, shortCircuit: true } : next(specifier, context),
  });
}

/** The app's own Better Auth, bound to the harness's DATABASE_URL. */
export async function loadAuth() {
  resolveServerOnly();
  const { auth } = await import('../../src/lib/auth');
  return auth;
}
type Auth = Awaited<ReturnType<typeof loadAuth>>;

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
    // Stays for the whole run: an error without a listener would end this process before its cleanup.
    server.on('error', reject);
    server.listen(socketPath, () => {
      try {
        chmodSync(socketPath, 0o600);
        resolve(server);
      } catch (error) {
        // An exception of this callback would escape the promise, and with it every cleanup.
        server.close(() => reject(error));
      }
    });
  });
}

export async function writeStates(
  auth: Auth,
  directory: string,
  origin: string,
  population: SeededPopulation,
  tenant: string
) {
  await runSequentially(SIGNED_IN, async actor => {
    const header = await signIn(auth, population.email(actor), population.password, origin);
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
  });
}
