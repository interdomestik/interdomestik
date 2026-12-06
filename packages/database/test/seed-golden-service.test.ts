import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertOwnedGoldenDatabase,
  withOwnedGoldenService,
  type GoldenService,
} from './pg/seed-golden-service';

function dockerFixture() {
  let metadata: Record<string, unknown>;
  const calls: string[][] = [];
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
      metadata = {
        id,
        image,
        reference: args.at(-3),
        running: true,
        labels: { [key]: value },
        ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '54321' }] },
      };
      return id;
    }
    if (args[0] === 'inspect') return JSON.stringify(metadata);
    if (args[0] === 'exec' || args[0] === 'rm' || args[0] === 'ps') return '';
    assert.fail(`Unexpected Docker operation ${args[0]}`);
  };
  return {
    invoke,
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
