import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { resolveE2eRuntimeUrl } from '../e2e-runtime-role.mjs';

import {
  CODE_LOGIN_MAILPIT_IMAGE,
  CODE_LOGIN_PGDATA,
  CODE_LOGIN_POSTGRES_IMAGE,
  CODE_LOGIN_RUN_LABEL,
  codeLoginProofLease,
  localProofContainerInspector,
  localProofDocker,
} from './code-login-proof-lease.mjs';

const HOST = '127.0.0.1';
const DATABASE = 'interdomestik_test';
const portBinding = /^127\.0\.0\.1:([1-9]\d{0,4})$/u;
const containerId = /^[a-f\d]{64}$/u;
const terminationCodes = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

async function chooseAppPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen({ host: HOST, port: 0, exclusive: true }, () => {
      const { port } = server.address();
      server.close(error => (error ? reject(error) : resolve(port)));
    });
  });
}

function publishedPort(docker, id, internalPort) {
  const matched = portBinding.exec(docker(['port', id, `${internalPort}/tcp`]));
  if (!matched) throw new Error('Code-login proof could not map a disposable service port.');
  return matched[1];
}

async function waitForHealth(ids, inspect, pause) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const containers = ids.map(id => inspect(id));
    if (containers.some(item => !item.State?.Running || item.State.Health?.Status === 'unhealthy'))
      break;
    if (containers.every(item => item.State.Health?.Status === 'healthy')) return;
    await pause(1_000);
  }
  throw new Error('Code-login proof disposable services did not become healthy.');
}

function serviceEnv(env, docker, ids, { run, password, appPort }) {
  const [postgres, mailpit] = ids;
  const http = port => `http://${HOST}:${port}`;
  const db = `postgresql://postgres:${password}@${HOST}:${publishedPort(docker, postgres, 5432)}/${DATABASE}`;
  const runtime = resolveE2eRuntimeUrl(db);
  const app = http(appPort);
  const child = {
    ...env,
    DATABASE_URL: db,
    DATABASE_URL_RLS: runtime,
    E2E_DATABASE_URL: db,
    E2E_DATABASE_URL_RLS: runtime,
    E2E_SERVER_DATABASE_URL_RLS: runtime,
    E2E_MAILPIT_API: http(publishedPort(docker, mailpit, 8025)),
    E2E_OTP_PROOF_REQUIRED: '1',
    E2E_SMTP_HOST: HOST,
    E2E_SMTP_PORT: publishedPort(docker, mailpit, 1025),
    NEXT_PUBLIC_APP_URL: app,
    BETTER_AUTH_URL: app,
    BETTER_AUTH_SECRET: randomBytes(32).toString('base64url'),
    OTP_RATE_LIMIT_HMAC_SECRET: randomBytes(32).toString('hex'),
    PLAYWRIGHT: '1',
    PLAYWRIGHT_BASE_URL: app,
    PW_PORT: String(appPort),
    PORT: String(appPort),
    NEXT_PUBLIC_BILLING_TEST_MODE: '1',
    INTERDOMESTIK_LOCAL_E2E: '1',
    DEFAULT_PUBLIC_TENANT_ID: 'tenant_ks',
    INTERDOMESTIK_CODE_LOGIN_PROOF_RUN: run,
    INTERDOMESTIK_CODE_LOGIN_PROOF_POSTGRES: postgres,
    INTERDOMESTIK_CODE_LOGIN_PROOF_MAILPIT: mailpit,
  };
  const tenants = ['ks', 'mk', 'al', 'pilot', 'ida'];
  const permitted = [app, `http://localhost:${appPort}`];
  for (const tenant of tenants) {
    const nip = `${tenant}.${HOST}.nip.io:${appPort}`;
    child[`${tenant.toUpperCase()}_HOST`] = nip;
    permitted.push(`http://${nip}`, `http://${tenant}.localhost:${appPort}`);
  }
  child.BETTER_AUTH_TRUSTED_ORIGINS = permitted.join(',');
  delete child.IDENTITY_CODE_LOGIN;
  return child;
}

function installCleanup(docker, inspect, run) {
  const ownership = `${CODE_LOGIN_RUN_LABEL}=${run}`;
  let attempted = false;
  let cleaned = false;
  const known = new Set();
  const cleanup = () => {
    if (!attempted || cleaned) return;
    cleaned = true;
    let failed = false;
    let matches = [];
    try {
      matches = docker(['ps', '--all', '--quiet', '--no-trunc', '--filter', `label=${ownership}`])
        .split(/\s+/u)
        .filter(id => containerId.test(id));
    } catch {
      failed = true;
    }
    for (const id of [...new Set([...known, ...matches])].reverse()) {
      try {
        const container = inspect(id);
        if (container?.Id === id && container.Config?.Labels?.[CODE_LOGIN_RUN_LABEL] === run) {
          docker(['rm', '--force', id]);
        }
      } catch {
        failed = true;
      }
    }
    if (failed) {
      process.stderr.write('Code-login proof could not confirm cleanup of its disposable lease.\n');
      process.exitCode = 1;
    }
  };
  const signals = Object.entries(terminationCodes).map(([signal, code]) => [
    signal,
    () => {
      cleanup();
      setImmediate(() => process.exit(code));
    },
  ]);
  process.once('exit', cleanup);
  for (const [signal, handler] of signals) process.once(signal, handler);
  return {
    launch(args) {
      attempted = true;
      const id = docker(
        ['run', '--pull', 'never', '--rm', '--detach', '--label', ownership, ...args],
        30_000
      );
      if (!containerId.test(id)) throw new Error('Code-login proof container launch was refused.');
      known.add(id);
      return id;
    },
    close() {
      process.removeListener('exit', cleanup);
      for (const [signal, handler] of signals) process.removeListener(signal, handler);
      cleanup();
    },
  };
}

function ensureImages(docker) {
  for (const image of [CODE_LOGIN_POSTGRES_IMAGE, CODE_LOGIN_MAILPIT_IMAGE]) {
    try {
      docker(['image', 'inspect', image]);
    } catch {
      docker(['pull', image], 120_000);
    }
  }
}

export async function withCodeLoginProofServices(
  callback,
  {
    env = process.env,
    makeDocker = localProofDocker,
    makeInspector = localProofContainerInspector,
    appPort = chooseAppPort,
    proofRun = randomUUID(),
    pause = delay,
  } = {}
) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(proofRun)) {
    throw new Error('Code-login proof run identity was refused.');
  }
  const run = proofRun;
  const password = randomBytes(24).toString('hex');
  const docker = makeDocker({ ...env, POSTGRES_PASSWORD: password });
  const inspect = makeInspector(env);
  const localPort = await appPort();
  const cleanup = installCleanup(docker, inspect, run);
  try {
    ensureImages(docker);
    const postgres = cleanup.launch([
      '--tmpfs',
      CODE_LOGIN_PGDATA,
      '--env',
      `PGDATA=${CODE_LOGIN_PGDATA}`,
      '--env',
      'POSTGRES_PASSWORD',
      '--env',
      `POSTGRES_DB=${DATABASE}`,
      '--publish',
      `${HOST}::5432`,
      '--health-cmd',
      `pg_isready -U postgres -d ${DATABASE}`,
      '--health-interval',
      '1s',
      CODE_LOGIN_POSTGRES_IMAGE,
    ]);
    const mailpit = cleanup.launch([
      '--publish',
      `${HOST}::1025`,
      '--publish',
      `${HOST}::8025`,
      '--health-cmd',
      '/mailpit readyz',
      '--health-interval',
      '1s',
      CODE_LOGIN_MAILPIT_IMAGE,
    ]);
    const ids = [postgres, mailpit];
    await waitForHealth(ids, inspect, pause);
    const proofEnv = serviceEnv(env, docker, ids, { run, password, appPort: localPort });
    const lease = codeLoginProofLease(proofEnv, inspect);
    return await callback(proofEnv, { run: lease.run, appPort: localPort });
  } finally {
    cleanup.close();
  }
}
