import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';
import { withDisposableCleanup } from '../../src/disposable-client';
import {
  GoldenOwnershipError,
  reconcileGoldenContainer,
  type GoldenRecoveryHandle,
} from './seed-golden-service-recovery';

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

type GoldenServiceControl = {
  invoke: Invoke;
  delay(): Promise<unknown>;
  reportRecovery?(handle: GoldenRecoveryHandle): void;
};
const defaultControl: GoldenServiceControl = { invoke, delay: () => setTimeout(1000) };

async function waitForGoldenService(
  probe: () => Promise<boolean>,
  delay: GoldenServiceControl['delay'],
  attempts: number
): Promise<boolean> {
  if (attempts === 0) return false;
  if (await probe()) return true;
  await delay();
  return waitForGoldenService(probe, delay, attempts - 1);
}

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
  control = defaultControl
) {
  for (const key of ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG']) {
    assert.ok(!process.env[key], `golden fixture refuses a Docker override: ${key}`);
  }
  const token = randomBytes(24).toString('hex');
  const marker = randomBytes(24).toString('hex');
  const password = randomBytes(24).toString('hex');
  const nameToken = randomBytes(24).toString('hex');
  assert.equal(new Set([token, marker, password, nameToken]).size, 4);
  const name = `interdomestik-golden-${nameToken}`;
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
    if (
      result.id !== container ||
      result.name !== `/${name}` ||
      result.image !== imageId ||
      result.reference !== image ||
      result.labels?.[labelKey] !== token
    ) {
      throw new GoldenOwnershipError('golden container ownership readback changed');
    }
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
        const launchedId = await command(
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
            `interdomestik.golden_fixture_marker=${marker}`,
          ],
          { ...process.env, POSTGRES_PASSWORD: password }
        );
        id = launchedId;
        assert.match(launchedId, /^[a-f0-9]{64}$/u, 'record a complete owned container ID');
        const ready = await waitForGoldenService(
          async () => {
            await verify();
            try {
              await command([
                'exec',
                launchedId,
                'pg_isready',
                '-q',
                '-h',
                '127.0.0.1',
                '-U',
                'postgres',
                '-d',
                'postgres',
              ]);
              return true;
            } catch {
              check();
              return false;
            }
          },
          () => control.delay(),
          45
        );
        assert.ok(ready, 'owned golden service became ready');
        const databaseUrl = `postgresql://postgres:${password}@${await verify()}/postgres`;
        const service = Object.freeze({ databaseUrl, marker });
        state = { active: true, databaseUrl, verify, check };
        owned.set(service, state);
        check();
        return work(service);
      },
      async () => {
        if (state) state.active = false;
        if (!attempted) return;
        await reconcileGoldenContainer({
          invoke: raw,
          delay: control.delay,
          discover,
          verify: metadata,
          handle: { name, label: `${labelKey}=${token}`, reference: image, imageId: imageId!, id },
          reportRecovery: control.reportRecovery,
        });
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
