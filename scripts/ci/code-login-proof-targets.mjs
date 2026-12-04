import runtimeUrl from '../../packages/database/src/testing/e2e-runtime-url.cjs';

const databaseVariables = [
  'DATABASE_URL',
  'DATABASE_URL_RLS',
  'E2E_DATABASE_URL',
  'E2E_DATABASE_URL_RLS',
  'E2E_SERVER_DATABASE_URL_RLS',
];
const databaseOverrides = [
  'PGHOST',
  'PGHOSTADDR',
  'PGPORT',
  'PGDATABASE',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGOPTIONS',
];

function refuse(destination) {
  throw new Error(`Code-login proof refused the ${destination} destination.`);
}

function databaseDestination(value) {
  try {
    runtimeUrl.assertE2eRuntimeTarget(value);
  } catch {
    refuse('database');
  }
  const url = new URL(value);
  if (url.hostname !== '127.0.0.1' || !url.port) refuse('database');
  return `${url.port}${url.pathname}`;
}

function loopbackOrigin(value, destination) {
  if (typeof value !== 'string') refuse(destination);
  let url;
  try {
    url = new URL(value);
  } catch {
    refuse(destination);
  }
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    ![url.origin, `${url.origin}/`].includes(value)
  ) {
    refuse(destination);
  }
  return url.origin;
}

function assertDatabaseTargets(env, databaseUrl) {
  const database = databaseDestination(databaseUrl);
  if (
    !(env.DATABASE_URL || env.E2E_DATABASE_URL) ||
    databaseOverrides.some(key => Object.hasOwn(env, key))
  ) {
    refuse('database');
  }
  for (const key of databaseVariables) {
    if (databaseDestination(env[key]) !== database) refuse('database');
  }
  let runtime;
  try {
    runtime = runtimeUrl.resolveE2eRuntimeUrl(env.DATABASE_URL);
  } catch {
    refuse('database');
  }
  if (
    env.E2E_DATABASE_URL !== env.DATABASE_URL ||
    databaseVariables.slice(1).some(key => key !== 'E2E_DATABASE_URL' && env[key] !== runtime)
  )
    refuse('database runtime role');
}

function assertApplicationTargets(env, appOrigin) {
  const app = loopbackOrigin(appOrigin, 'application');
  for (const value of [env.NEXT_PUBLIC_APP_URL, env.BETTER_AUTH_URL]) {
    if (loopbackOrigin(value, 'application') !== app) refuse('application');
  }
  if (env.PLAYWRIGHT_BASE_URL && loopbackOrigin(env.PLAYWRIGHT_BASE_URL, 'application') !== app) {
    refuse('application');
  }
  const appPort = new URL(app).port;
  const origins = new Set([app, `http://localhost:${appPort}`]);
  for (const tenant of ['ks', 'mk', 'al', 'pilot', 'ida']) {
    const hosts = [`${tenant}.127.0.0.1.nip.io:${appPort}`, `${tenant}.localhost:${appPort}`];
    const configured = env[`${tenant.toUpperCase()}_HOST`];
    if (configured && !hosts.includes(configured)) refuse('application');
    for (const host of hosts) origins.add(`http://${host}`);
  }
  if (
    env.BETTER_AUTH_TRUSTED_ORIGINS &&
    !env.BETTER_AUTH_TRUSTED_ORIGINS.split(',').every(origin => origins.has(origin.trim()))
  ) {
    refuse('application');
  }
}

// A loopback URL alone does not prove ownership. The caller supplies a lease
// from the services it owns before starting the gate.
export function assertCodeLoginProofTargets(env, lease) {
  if (!lease) refuse('disposable service');
  assertDatabaseTargets(env, lease.databaseUrl);
  assertApplicationTargets(env, lease.appOrigin);
  const mailpit = loopbackOrigin(lease.mailpitOrigin, 'mailbox');
  if (
    loopbackOrigin(env.E2E_MAILPIT_API, 'mailbox') !== mailpit ||
    lease.smtpHost !== '127.0.0.1' ||
    !Number.isInteger(lease.smtpPort) ||
    lease.smtpPort < 1 ||
    lease.smtpPort > 65535 ||
    env.E2E_SMTP_HOST !== lease.smtpHost ||
    env.E2E_SMTP_PORT !== String(lease.smtpPort) ||
    env.E2E_OTP_PROOF_REQUIRED !== '1' ||
    env.RESEND_API_KEY
  ) {
    refuse('synthetic mail');
  }
}
