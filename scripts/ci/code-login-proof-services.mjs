import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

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
  const app = http(appPort);
  const child = {
    ...env,
    DATABASE_URL: db,
    DATABASE_URL_RLS: db,
    E2E_DATABASE_URL: db,
    E2E_DATABASE_URL_RLS: db,
    E2E_SERVER_DATABASE_URL_RLS: db,
    E2E_MAILPIT_API: http(publishedPort(docker, mailpit, 8025)),
    E2E_OTP_PROOF_REQUIRED: '1',
    E2E_SMTP_HOST: HOST,
    E2E_SMTP_PORT: publishedPort(docker, mailpit, 1025),
    NEXT_PUBLIC_APP_URL: app,
    BETTER_AUTH_URL: app,
    BETTER_AUTH_SECRET: randomBytes(32).toString('base64url'),
    OTP_RATE_LIMIT_HMAC_SECRET: randomBytes(32).toString('hex'),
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

export async function withCodeLoginProofServices(
  callback,
  {
    env = process.env,
    makeDocker = localProofDocker,
    makeInspector = localProofContainerInspector,
    appPort = chooseAppPort,
    pause = delay,
  } = {}
) {
  const run = randomUUID();
  const password = randomBytes(24).toString('hex');
  const docker = makeDocker({ ...env, POSTGRES_PASSWORD: password });
  const inspect = makeInspector(env);
  const localPort = await appPort();
  const ids = [];
  const launch = args => {
    const id = docker(
      ['run', '--rm', '--detach', '--label', `${CODE_LOGIN_RUN_LABEL}=${run}`, ...args],
      120_000
    );
    if (!containerId.test(id)) throw new Error('Code-login proof container launch was refused.');
    ids.push(id);
  };
  const cleanup = () => {
    for (const id of ids.splice(0).reverse()) {
      try {
        docker(['rm', '--force', id]);
      } catch {
        process.stderr.write('Code-login proof could not clean up an owned container.\n');
        process.exitCode = 1;
      }
    }
  };
  process.once('exit', cleanup);
  try {
    launch([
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
    launch([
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
    await waitForHealth(ids, inspect, pause);
    const proofEnv = serviceEnv(env, docker, ids, { run, password, appPort: localPort });
    codeLoginProofLease(proofEnv, inspect);
    return await callback(proofEnv);
  } finally {
    process.removeListener('exit', cleanup);
    cleanup();
  }
}
