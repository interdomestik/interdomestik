import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';
import { withDisposableCleanup } from '../../src/disposable-client';

const image =
  'docker.io/library/postgres:17.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7';
const labelKey = 'org.interdomestik.golden-proof';
const inspectFormat =
  '{"id":{{json .Id}},"image":{{json .Image}},"reference":{{json .Config.Image}},"running":{{json .State.Running}},"labels":{{json .Config.Labels}},"ports":{{json .NetworkSettings.Ports}}}';
const execute = promisify(execFile);
type Invoke = (args: string[], env?: NodeJS.ProcessEnv) => Promise<string>;
const invoke: Invoke = async (args, env = process.env) => {
  try {
    const result = await execute('docker', args, { env, timeout: 30_000, maxBuffer: 8192 });
    return result.stdout.trim();
  } catch {
    throw new Error('Golden Docker operation failed');
  }
};

export type GoldenService = Readonly<{ databaseUrl: string; marker: string }>;
type State = { active: boolean; databaseUrl: string; verify(): Promise<string> };
const owned = new WeakMap<GoldenService, State>();

export async function assertOwnedGoldenDatabase(service: GoldenService, actualUrl: string) {
  const state = owned.get(service);
  assert.ok(state?.active, 'golden database is not an active owned disposable lifetime');
  assert.ok(actualUrl === state.databaseUrl, 'golden database does not match its owned lifetime');
  const address = await state.verify();
  assert.equal(new URL(actualUrl).host, address, 'owned golden endpoint changed');
}

function endpoint(ports: Record<string, { HostIp: string; HostPort: string }[]>) {
  assert.deepEqual(Object.keys(ports), ['5432/tcp'], 'only the PostgreSQL port is published');
  const entries = ports['5432/tcp'];
  assert.equal(entries.length, 1, 'exactly one loopback binding');
  assert.equal(entries[0].HostIp, '127.0.0.1', 'golden binding is loopback only');
  assert.match(entries[0].HostPort, /^[1-9]\d{0,4}$/u);
  assert.ok(Number(entries[0].HostPort) <= 65535);
  return `${entries[0].HostIp}:${entries[0].HostPort}`;
}

export async function withOwnedGoldenService<T>(
  work: (service: GoldenService) => Promise<T>,
  control: { invoke: Invoke; delay(): Promise<unknown> } = { invoke, delay: () => setTimeout(1000) }
) {
  for (const key of ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG']) {
    assert.ok(!process.env[key], `golden fixture refuses a Docker override: ${key}`);
  }
  const command = control.invoke;
  const socket = await command(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
  assert.match(socket, /^unix:\/\/\//u, 'golden Docker context uses a local socket');
  const imageId = await command(['image', 'inspect', image, '--format', '{{.Id}}']);
  assert.match(imageId, /^sha256:[a-f0-9]{64}$/u);
  const token = randomBytes(24).toString('hex');
  const password = randomBytes(24).toString('hex');
  assert.ok(token !== password);
  const id = await command(
    [
      'run',
      '--detach',
      '--pull=never',
      '--platform',
      'linux/amd64',
      '--label',
      `${labelKey}=${token}`,
      '--memory',
      '1g',
      '--memory-swap',
      '1g',
      '--cpus',
      '2',
      '--tmpfs',
      '/var/lib/postgresql/data:size=768m',
      '--publish',
      '127.0.0.1::5432',
      '--env',
      'POSTGRES_PASSWORD',
      '--env',
      'POSTGRES_USER=postgres',
      '--env',
      'POSTGRES_DB=postgres',
      image,
      '-c',
      `interdomestik.golden_fixture_marker=${token}`,
    ],
    { ...process.env, POSTGRES_PASSWORD: password }
  );
  assert.match(id, /^[a-f0-9]{64}$/u, 'record a complete owned container ID');
  let state: State | undefined;
  const metadata = async () => {
    const result = JSON.parse(await command(['inspect', '--format', inspectFormat, id]));
    assert.ok(
      result.id === id &&
        result.image === imageId &&
        result.reference === image &&
        result.labels?.[labelKey] === token,
      'golden container ownership readback changed'
    );
    return result;
  };
  const verify = async () => {
    const result = await metadata();
    assert.equal(result.running, true, 'owned golden service is running');
    return endpoint(result.ports);
  };
  return withDisposableCleanup(
    async () => {
      let ready = false;
      for (let attempt = 0; attempt < 45; attempt++) {
        await verify();
        try {
          await command([
            'exec',
            id,
            'pg_isready',
            '-q',
            '-h',
            '127.0.0.1',
            '-U',
            'postgres',
            '-d',
            'postgres',
          ]);
          ready = true;
          break;
        } catch {
          await control.delay();
        }
      }
      assert.ok(ready, 'owned golden service became ready');
      const databaseUrl = `postgresql://postgres:${password}@${await verify()}/postgres`;
      const service = Object.freeze({ databaseUrl, marker: token });
      state = { active: true, databaseUrl, verify };
      owned.set(service, state);
      return work(service);
    },
    async () => {
      if (state) state.active = false;
      await metadata();
      await command(['rm', '--force', '--volumes', id]);
      assert.equal(
        await command(['ps', '--all', '--no-trunc', '--filter', `id=${id}`, '--format', '{{.ID}}']),
        '',
        'owned golden container disposal verified'
      );
    },
    'Golden proof and owned service disposal both failed'
  );
}
