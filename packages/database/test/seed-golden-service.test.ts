import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertGoldenServiceActive,
  assertOwnedGoldenDatabase,
  withOwnedGoldenService,
  type GoldenService,
} from './pg/seed-golden-service';

function dockerFixture() {
  let metadata: Record<string, unknown>;
  const calls: string[][] = [];
  let created = false;
  let failRun = false;
  let cancel: 'run' | 'exec' | 'rm' | undefined;
  const id = 'a'.repeat(64);
  const image = `sha256:${'b'.repeat(64)}`;
  const invoke = async (args: string[], env?: NodeJS.ProcessEnv) => {
    calls.push(args);
    if (args[0] === 'context') return 'unix:///var/run/docker.sock';
    if (args[0] === 'image') return image;
    if (args[0] === 'run') {
      const label = args[args.indexOf('--label') + 1];
      const [key, value] = label.split('=');
      assert.match(env?.POSTGRES_PASSWORD ?? '', /^[a-f0-9]{48}$/);
      assert.equal(args.includes(env!.POSTGRES_PASSWORD!), false, 'password only through env name');
      assert.ok(args.includes('POSTGRES_PASSWORD'));
      assert.ok(args.includes('1g'));
      created = true;
      metadata = {
        id,
        name: `/${args[args.indexOf('--name') + 1]}`,
        image,
        reference: args.at(-3),
        running: true,
        labels: { [key]: value },
        ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '54321' }] },
      };
      if (cancel === 'run') process.emit('SIGTERM', 'SIGTERM');
      if (failRun) throw new Error('simulated Docker timeout after side effect');
      return id;
    }
    if (args[0] === 'inspect') return JSON.stringify(metadata);
    if (args[0] === 'exec') {
      if (cancel === 'exec') process.emit('SIGINT', 'SIGINT');
      return '';
    }
    if (args[0] === 'rm') {
      if (cancel === 'rm') process.emit('SIGTERM', 'SIGTERM');
      created = false;
      return '';
    }
    if (args[0] === 'ps') return created ? id : '';
    assert.fail(`Unexpected Docker operation ${args[0]}`);
  };
  return {
    invoke,
    failAfterCreate() {
      failRun = true;
    },
    cancelBeforeChild(phase: 'run' | 'exec' | 'rm') {
      cancel = phase;
    },
    delay: async () => {},
    calls,
    change: (patch: Record<string, unknown>) => {
      Object.assign(metadata, patch);
    },
  };
}

test('the owned service binds the exact URL and removes only its own container after the callback', async () => {
  const fixture = dockerFixture();
  let previous: GoldenService | undefined;
  await withOwnedGoldenService(async service => {
    previous = service;
    await assertOwnedGoldenDatabase(service, service.databaseUrl);
    assert.equal(new URL(service.databaseUrl).port, '54321');
    assert.equal(
      fixture.calls.some(call => call[0] === 'rm'),
      false
    );
  }, fixture);
  assert.equal(fixture.calls.filter(call => call[0] === 'run').length, 1);
  assert.equal(fixture.calls.filter(call => call[0] === 'rm').length, 1);
  await assert.rejects(
    assertOwnedGoldenDatabase(previous!, previous!.databaseUrl),
    /not an active owned/
  );
});

test('an otherwise eligible unclaimed loopback database refuses before any writes', async () => {
  const fixture = dockerFixture();
  let writes = 0;
  await withOwnedGoldenService(async service => {
    const unclaimed = new URL(service.databaseUrl);
    unclaimed.port = '54322';
    await assert.rejects(async () => {
      await assertOwnedGoldenDatabase(service, unclaimed.toString());
      writes++;
    }, /does not match/);
    await assert.rejects(
      assertOwnedGoldenDatabase({ ...service }, service.databaseUrl),
      /not an active owned/
    );
    assert.equal(writes, 0);
  }, fixture);
});

test('readback changes to the actual endpoint refuse before role writes', async () => {
  const fixture = dockerFixture();
  await withOwnedGoldenService(async service => {
    fixture.change({ ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '54322' }] } });
    let writes = 0;
    await assert.rejects(async () => {
      await assertOwnedGoldenDatabase(service, service.databaseUrl);
      writes++;
    }, /endpoint changed/);
    assert.equal(writes, 0);
  }, fixture);
});

test('ownership drift refuses disposal of a container whose label changed', async () => {
  const fixture = dockerFixture();
  await assert.rejects(
    withOwnedGoldenService(async () => {
      fixture.change({ labels: {} });
    }, fixture),
    /ownership readback/
  );
  assert.equal(
    fixture.calls.some(call => call[0] === 'rm'),
    false
  );
});

test('child failure still joins owned container disposal', async () => {
  const fixture = dockerFixture();
  await assert.rejects(
    withOwnedGoldenService(async () => {
      throw new Error('child failed');
    }, fixture),
    /child failed/
  );
  assert.equal(fixture.calls.filter(call => call[0] === 'rm').length, 1);
});

test('a lost Docker run response recovers only the owned labelled container', async () => {
  const fixture = dockerFixture();
  fixture.failAfterCreate();
  await assert.rejects(
    withOwnedGoldenService(async () => assert.fail('no child'), fixture),
    /simulated Docker timeout/
  );
  assert.equal(fixture.calls.filter(call => call[0] === 'rm').length, 1);
  const discovery = fixture.calls.find(call => call[0] === 'ps');
  assert.ok(discovery?.some(arg => arg.startsWith('label=org.interdomestik.golden-proof=')));
  assert.ok(discovery?.some(arg => arg.startsWith('name=^/interdomestik-golden-')));
});

test('cancellation during startup and readiness joins recovery before any child can start', async t => {
  for (const phase of ['run', 'exec'] as const) {
    await t.test(phase, async () => {
      const signals = ['SIGINT', 'SIGTERM'].map(signal => process.listenerCount(signal));
      const fixture = dockerFixture();
      fixture.cancelBeforeChild(phase);
      await assert.rejects(
        withOwnedGoldenService(async () => assert.fail('no child'), fixture),
        /cancelled/
      );
      assert.equal(fixture.calls.filter(call => call[0] === 'rm').length, 1);
      assert.deepEqual(
        ['SIGINT', 'SIGTERM'].map(signal => process.listenerCount(signal)),
        signals
      );
    });
  }
});

test('cancellation during role setup refuses the next write and still disposes the owned service', async () => {
  const fixture = dockerFixture();
  let writes = 0;
  await assert.rejects(
    withOwnedGoldenService(async service => {
      process.emit('SIGINT', 'SIGINT');
      assertGoldenServiceActive(service, service.databaseUrl);
      writes++;
    }, fixture),
    /cancelled/
  );
  assert.equal(writes, 0);
  assert.equal(fixture.calls.filter(call => call[0] === 'rm').length, 1);
});

test('cancellation during disposal finishes cleanup and cannot return success', async () => {
  const fixture = dockerFixture();
  fixture.cancelBeforeChild('rm');
  await assert.rejects(
    withOwnedGoldenService(async () => 42, fixture),
    /cancelled/
  );
  assert.equal(fixture.calls.filter(call => call[0] === 'rm').length, 1);
  assert.equal(fixture.calls.at(-1)?.[0], 'ps');
});
