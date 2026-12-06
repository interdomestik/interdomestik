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
  '{"id":{{json .Id}},"name":{{json .Name}},"image":{{json .Image}},"reference":{{json .Config.Image}},"running":{{json .State.Running}},"labels":{{json .Config.Labels}},"ports":{{json .NetworkSettings.Ports}}}';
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
type State = { active: boolean; databaseUrl: string; check(): void; verify(): Promise<string> };
const owned = new WeakMap<GoldenService, State>();

export function assertGoldenServiceActive(service: GoldenService, actualUrl: string) {
  const state = owned.get(service);
  assert.ok(state?.active, 'golden database is not an active owned disposable lifetime');
  assert.ok(actualUrl === state.databaseUrl, 'golden database does not match its owned lifetime');
  state.check();
  return state;
}

export async function assertOwnedGoldenDatabase(service: GoldenService, actualUrl: string) {
  const state = assertGoldenServiceActive(service, actualUrl);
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
  const token = randomBytes(24).toString('hex');
  const password = randomBytes(24).toString('hex');
  assert.ok(token !== password);
  const name = `interdomestik-golden-${token}`;
  let cancelled = false;
  let attempted = false;
  let id: string | undefined;
  let imageId: string | undefined;
  let state: State | undefined;
  const stop = () => {
    cancelled = true;
  };
  const check = () => {
    assert.ok(!cancelled, 'owned golden service was cancelled');
  };
  const raw = control.invoke;
  const command: Invoke = async (args, env) => {
    check();
    const value = await raw(args, env);
    check();
    return value;
  };
  const discover = () =>
    raw([
      'ps',
      '--all',
      '--no-trunc',
      '--filter',
      `label=${labelKey}=${token}`,
      '--filter',
      `name=^/${name}$`,
      '--format',
      '{{.ID}}',
    ]);
  const metadata = async (container: string) => {
    const result = JSON.parse(await raw(['inspect', '--format', inspectFormat, container]));
    assert.ok(
      result.id === container &&
        result.name === `/${name}` &&
        result.image === imageId &&
        result.reference === image &&
        result.labels?.[labelKey] === token,
      'golden container ownership readback changed'
    );
    return result;
  };
  const verify = async () => {
    check();
    assert.ok(id, 'owned golden service has a complete ID');
    const result = await metadata(id);
    check();
    assert.equal(result.running, true, 'owned golden service is running');
    return endpoint(result.ports);
  };
  // Install cancellation and recovery before Docker may create anything, even if run loses its reply.
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    const value = await withDisposableCleanup(
      async () => {
        const socket = await command([
          'context',
          'inspect',
          '--format',
          '{{.Endpoints.docker.Host}}',
        ]);
        assert.match(socket, /^unix:\/\/\//u, 'golden Docker context uses a local socket');
        imageId = await command(['image', 'inspect', image, '--format', '{{.Id}}']);
        assert.match(imageId, /^sha256:[a-f0-9]{64}$/u);
        attempted = true;
        id = await command(
          [
            'run',
            '--detach',
            '--pull=never',
            '--platform',
            'linux/amd64',
            '--name',
            name,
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
            check();
            await control.delay();
          }
        }
        assert.ok(ready, 'owned golden service became ready');
        const databaseUrl = `postgresql://postgres:${password}@${await verify()}/postgres`;
        const service = Object.freeze({ databaseUrl, marker: token });
        state = { active: true, databaseUrl, verify, check };
        owned.set(service, state);
        check();
        return work(service);
      },
      async () => {
        if (state) state.active = false;
        if (!attempted) return;
        const found = (await discover()).split('\n').filter(Boolean);
        assert.ok(
          found.length <= 1,
          'at most one container matches this owned random name and label'
        );
        if (id && found.length)
          assert.equal(found[0], id, 'recovery keeps the recorded container identity');
        if (id && found.length === 0) {
          const remaining = await raw([
            'ps',
            '--all',
            '--no-trunc',
            '--filter',
            `id=${id}`,
            '--format',
            '{{.ID}}',
          ]);
          if (remaining) {
            assert.equal(remaining, id, 'recovery found only the recorded ID');
            found.push(id);
          }
        }
        assert.ok(
          id || found.length === 1,
          'GOLDEN_DOCKER_OUTCOME_UNCERTAIN: no creation response or owned object'
        );
        for (const container of found) {
          assert.match(container, /^[a-f0-9]{64}$/u);
          await metadata(container);
          await raw(['rm', '--force', '--volumes', container]);
        }
        assert.equal(await discover(), '', 'owned golden container disposal verified');
      },
      'Golden proof and owned service disposal both failed'
    );
    check();
    return value;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}
