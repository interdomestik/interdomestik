// Only the M5 prototype uses these disposable ports. The owned-session expiry fixture
// admits the existing Mac and CI mappings, not arbitrary ports or databases.
import { setTimeout as delay } from 'node:timers/promises';
import { parseContainer, parseLocalEndpoint } from './verify-machine-docker.mjs';
import { DATABASE_ENV_KEYS, HOST_ENV_KEYS } from './verify-machine-env.mjs';
import { localEnvFiles } from './verify-machine-env-files.mjs';
import { readCiPostgresDigest, runCommand } from './verify-machine-probe.mjs';

const targets = {
  ks: { database: 55438, app: 3310 },
  mk: { database: 5432, app: 3311 },
};

export function prototypeEnvironment(root, source) {
  const { files, unsearched } = localEnvFiles(root);
  if (files.length || unsearched.length) throw new Error('Use a checkout without local env files');
  if (
    source.GITHUB_ACTIONS === 'true' ||
    source.DOCKER_HOST ||
    source.DOCKER_CONTEXT ||
    source.NODE_DEBUG ||
    source.NODE_OPTIONS ||
    source.NODE_V8_COVERAGE
  ) {
    throw new Error('Use a clean local verify environment');
  }
  // No inherited overrides, external server, login proof, DB URL, PG*, or test filters.
  const names = [
    'PATH',
    'HOME',
    'USER',
    'LOGNAME',
    'SHELL',
    'TMPDIR',
    'LANG',
    'TERM',
    'PLAYWRIGHT_BROWSERS_PATH',
  ];
  return Object.fromEntries(names.filter(key => source[key]).map(key => [key, source[key]]));
}

export function projectDatabaseEnvironment(base, tenant) {
  const { database } = targets[tenant];
  const url = `postgresql://postgres:postgres@127.0.0.1:${database}/interdomestik_test`;
  return { ...base, ...Object.fromEntries(DATABASE_ENV_KEYS.map(key => [key, url])) };
}

export function projectEnvironment(base, tenant) {
  const { app } = targets[tenant];
  const env = {
    ...projectDatabaseEnvironment(base, tenant),
    HOSTNAME: '127.0.0.1',
    PORT: String(app),
    PW_PORT: String(app),
    PLAYWRIGHT_BASE_URL: `http://127.0.0.1:${app}`,
    STANDALONE_AUTOREBUILD: 'false',
    PW_PARALLEL_BUILD: '1',
    INTERDOMESTIK_TASK_OWNS_PORT: '0',
    SKIP_DOCKER_DOCTOR: '1',
  };
  for (const key of HOST_ENV_KEYS)
    env[key] = `${key.split('_')[0].toLowerCase()}.127.0.0.1.nip.io:${app}`;
  return env;
}

export function localDocker(root, exec = runCommand) {
  const context = exec('docker', ['context', 'show'], root);
  const socket = parseLocalEndpoint(
    exec(
      'docker',
      ['context', 'inspect', context, '--format', '{{json .Endpoints.docker.Host}}'],
      root
    )
  );
  if (!socket) throw new Error('Local Docker socket required');
  return args => exec('docker', ['--host', socket, ...args], root);
}

export function disposableDatabases(root, docker = localDocker(root)) {
  const digest = readCiPostgresDigest(root);
  if (!digest) throw new Error('Missing CI PostgreSQL pin');
  const image = `docker.io/library/postgres:17.12@${digest}`;
  const owned = new Map();

  function check(tenant) {
    const id = owned.get(tenant);
    const info = parseContainer(
      docker([
        'inspect',
        '--format',
        '{{.Config.Image}}|{{.State.Running}}|{{json .NetworkSettings.Ports}}',
        id,
      ])
    );
    const [binding] = info?.bindings ?? [];
    if (
      !info?.running ||
      info.image !== image ||
      info.bindings.length !== 1 ||
      binding.containerPort !== '5432/tcp' ||
      binding.hostIp !== '127.0.0.1' ||
      binding.hostPort !== String(targets[tenant].database)
    ) {
      throw new Error(`Unverified ${tenant} database binding`);
    }
  }

  async function start(tenant) {
    // Docker allocates the binding or fails. Never remove or reuse a named service.
    console.log(
      `[parallel] starting ${tenant} PostgreSQL on loopback port ${targets[tenant].database}`
    );
    const id = docker([
      'run',
      '--detach',
      '--rm',
      '--pull=never',
      '--platform',
      'linux/amd64',
      '--memory',
      '1g',
      '--cpus',
      '2',
      '--tmpfs',
      '/var/lib/postgresql/data',
      '--publish',
      `127.0.0.1:${targets[tenant].database}:5432`,
      '--env',
      'POSTGRES_DB=interdomestik_test',
      '--env',
      'POSTGRES_PASSWORD=postgres',
      image,
    ]);
    if (!/^[0-9a-f]{64}$/u.test(id) || [...owned.values()].includes(id)) {
      throw new Error('Missing distinct PostgreSQL container identity');
    }
    owned.set(tenant, id);
    console.log(`[parallel] ${tenant} container ${id}`);
    check(tenant);
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        docker([
          'exec',
          id,
          'pg_isready',
          '-h',
          '127.0.0.1',
          '-U',
          'postgres',
          '-d',
          'interdomestik_test',
        ]);
        return;
      } catch {
        await delay(1000);
      }
    }
    throw new Error(`${tenant} database did not become ready`);
  }

  function dispose() {
    for (const [tenant, id] of owned) {
      try {
        docker(['rm', '--force', '--volumes', id]);
        owned.delete(tenant);
      } catch {
        console.error(`[parallel] failed to remove owned ${tenant} container ${id}`);
      }
    }
    return owned.size === 0;
  }
  return { start, check, dispose };
}
