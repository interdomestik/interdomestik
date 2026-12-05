import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertCodeLoginProofTargets } from './code-login-proof-targets.mjs';

const DOCKER_BINARIES = [
  '/usr/bin/docker',
  '/Applications/OrbStack.app/Contents/MacOS/xbin/docker',
  '/Applications/Docker.app/Contents/Resources/bin/docker',
];
export const CODE_LOGIN_RUN_LABEL = 'org.interdomestik.code-login-proof.run';
export const CODE_LOGIN_PGDATA = '/var/lib/postgresql/data';
export const CODE_LOGIN_POSTGRES_IMAGE =
  'docker.io/library/postgres:16@sha256:ca0bd484cb98bf4b24eb1010e73fb3fcbd6714d240fbc1a10eea5b7dbecb641d';
export const CODE_LOGIN_MAILPIT_IMAGE =
  'axllent/mailpit:v1.30.2@sha256:37a38e48e9338cd7e89dfeb487f37b02ebfcd9cb23111bed2d345e79d37d6dd6';

function refuse() {
  throw new Error('Code-login proof could not verify its disposable lease.');
}

function port(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,4}$/u.test(value) || Number(value) > 65535) {
    refuse();
  }
  return Number(value);
}

function binding(container, guest) {
  const bindings = container.NetworkSettings?.Ports?.[`${guest}/tcp`];
  if (!Array.isArray(bindings) || bindings.length !== 1 || bindings[0]?.HostIp !== '127.0.0.1') {
    refuse();
  }
  return port(bindings[0].HostPort);
}

function environment(container) {
  const values = container.Config?.Env;
  if (!Array.isArray(values) || values.some(value => typeof value !== 'string')) refuse();
  return values;
}

function requireOwnedStorage(postgres, mailpit) {
  for (const container of [postgres, mailpit]) {
    const { Binds, VolumesFrom } = container.HostConfig ?? {};
    const { Mounts } = container;
    if (Binds?.length || VolumesFrom?.length || !Array.isArray(Mounts)) refuse();
  }
  if (
    !Object.hasOwn(postgres.HostConfig?.Tmpfs ?? {}, CODE_LOGIN_PGDATA) ||
    postgres.Mounts.some(
      mount => mount.Type !== 'tmpfs' || mount.Destination !== CODE_LOGIN_PGDATA
    ) ||
    environment(postgres)
      .filter(value => value.startsWith('PGDATA='))
      .join(',') !== `PGDATA=${CODE_LOGIN_PGDATA}` ||
    mailpit.Mounts.length ||
    mailpit.Path !== '/mailpit' ||
    !Array.isArray(mailpit.Args) ||
    mailpit.Args.length ||
    environment(mailpit).some(value => /^MP_/iu.test(value))
  ) {
    refuse();
  }
}

export function localProofDocker(dockerEnv) {
  if (dockerEnv.DOCKER_HOST || dockerEnv.DOCKER_CONTEXT) refuse();
  const docker = DOCKER_BINARIES.find(existsSync);
  if (!docker) refuse();

  function inspect(args, timeout = 10_000) {
    try {
      return execFileSync(docker, args, {
        env: { ...dockerEnv, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
        encoding: 'utf8',
        timeout,
        maxBuffer: 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    } catch {
      refuse();
    }
  }

  const context = inspect(['context', 'show']);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/u.test(context)) refuse();
  const endpoint = inspect([
    'context',
    'inspect',
    '--format',
    '{{.Endpoints.docker.Host}}',
    context,
  ]);
  if (!endpoint.startsWith('unix:///')) refuse();
  return (args, timeout) => inspect(['--context', context, ...args], timeout);
}

export function localProofContainerInspector(dockerEnv) {
  const docker = localProofDocker(dockerEnv);
  return id => {
    try {
      const result = JSON.parse(docker(['inspect', '--type', 'container', id]));
      if (Array.isArray(result) && result.length === 1) return result[0];
    } catch {
      refuse();
    }
    refuse();
  };
}

export function codeLoginProofLease(env, inspect) {
  const run = env.INTERDOMESTIK_CODE_LOGIN_PROOF_RUN;
  const postgresId = env.INTERDOMESTIK_CODE_LOGIN_PROOF_POSTGRES;
  const mailpitId = env.INTERDOMESTIK_CODE_LOGIN_PROOF_MAILPIT;
  if (
    typeof run !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(run) ||
    postgresId === mailpitId ||
    [postgresId, mailpitId].some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/u.test(id))
  )
    refuse();

  const appPort = port(/^http:\/\/127\.0\.0\.1:(\d+)$/u.exec(env.NEXT_PUBLIC_APP_URL)?.[1]);
  for (const variable of ['PW_PORT', 'PORT']) {
    if (Object.hasOwn(env, variable) && port(env[variable]) !== appPort) refuse();
  }

  function owned(id, image) {
    const container = inspect(id);
    if (
      container?.Id !== id ||
      container.Config?.Image !== image ||
      container.Config?.Labels?.[CODE_LOGIN_RUN_LABEL] !== run ||
      container.State?.Running !== true ||
      container.State.Health?.Status !== 'healthy'
    )
      refuse();
    return container;
  }

  const postgres = owned(postgresId, CODE_LOGIN_POSTGRES_IMAGE);
  const mailpit = owned(mailpitId, CODE_LOGIN_MAILPIT_IMAGE);
  requireOwnedStorage(postgres, mailpit);
  const databases = environment(postgres).filter(value => value.startsWith('POSTGRES_DB='));
  if (databases?.length !== 1 || !/^POSTGRES_DB=[a-z][a-z0-9_]{0,62}$/u.test(databases[0])) {
    refuse();
  }
  const [dbPort, smtpPort, mailpitPort] = [
    binding(postgres, 5432),
    binding(mailpit, 1025),
    binding(mailpit, 8025),
  ];
  if (new Set([appPort, dbPort, smtpPort, mailpitPort]).size !== 4) refuse();

  return {
    run,
    databaseUrl: `postgresql://127.0.0.1:${dbPort}/${databases[0].slice('POSTGRES_DB='.length)}`,
    appOrigin: env.NEXT_PUBLIC_APP_URL,
    mailpitOrigin: `http://127.0.0.1:${mailpitPort}`,
    smtpHost: '127.0.0.1',
    smtpPort,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length !== 3 || process.argv[2] !== '--verify') refuse();
    const lease = codeLoginProofLease(process.env, localProofContainerInspector(process.env));
    assertCodeLoginProofTargets(process.env, lease);
  } catch {
    process.stderr.write('[Gatekeeper] Disposable proof services could not be verified.\n');
    process.exitCode = 1;
  }
}
