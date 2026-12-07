import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertGoldenServiceActive,
  assertOwnedGoldenDatabase,
  withOwnedGoldenService,
  type GoldenService,
} from './pg/seed-golden-service';
import { dockerFixture } from './seed-golden-service.test-support';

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

test('uncertain creation is reconciled after an initially empty discovery instead of leaking it', async () => {
  const fixture = dockerFixture();
  fixture.failAfterCreate(1);
  await assert.rejects(
    withOwnedGoldenService(async () => assert.fail('no child'), fixture),
    /simulated Docker timeout/
  );
  assert.equal(fixture.exists(), false);
  assert.equal(fixture.calls.filter(call => call[0] === 'rm').length, 1);
  assert.ok(fixture.calls.filter(call => call[0] === 'ps').length >= 6);
  assert.deepEqual(fixture.recoveries, []);
});

test('an ambiguous removal response still verifies stable absence before completing cleanup', async () => {
  const fixture = dockerFixture();
  fixture.loseRemovalResponse();
  assert.equal(await withOwnedGoldenService(async () => 42, fixture), 42);
  assert.equal(fixture.exists(), false);
  const removal = fixture.calls.findIndex(call => call[0] === 'rm');
  assert.ok(removal > 0);
  assert.ok(fixture.calls.slice(removal + 1).filter(call => call[0] === 'ps').length >= 2);
  assert.deepEqual(fixture.recoveries, []);
});

test('an unavailable daemon fails closed and reports only an exact non-secret recovery handle', async () => {
  const fixture = dockerFixture();
  await assert.rejects(
    withOwnedGoldenService(async () => fixture.loseDaemon(), fixture),
    /GOLDEN_DOCKER_RECOVERY_REQUIRED/
  );
  assert.equal(fixture.exists(), true);
  assert.equal(fixture.calls.filter(call => call[0] === 'rm').length, 0);
  assert.equal(fixture.recoveries.length, 1);
  const handle = fixture.recoveries[0] as Record<string, string>;
  assert.deepEqual(Object.keys(handle).sort(), ['id', 'imageId', 'label', 'name', 'reference']);
  assert.equal(handle.id, 'a'.repeat(64));
  assert.equal(handle.imageId, `sha256:${'b'.repeat(64)}`);
  assert.match(handle.name, /^interdomestik-golden-[a-f0-9]{48}$/);
  assert.match(handle.label, /^org\.interdomestik\.golden-proof=[a-f0-9]{48}$/);
  assert.match(handle.reference, /^docker\.io\/library\/postgres:17\.12@sha256:[a-f0-9]{64}$/);
  const serialized = JSON.stringify(handle);
  assert.equal(serialized.includes(fixture.secrets().marker), false);
  assert.equal(serialized.includes(fixture.secrets().password), false);
  assert.equal(serialized.includes('postgresql://'), false);
  assert.ok(fixture.calls.filter(call => call[0] === 'ps').length >= 6);
});

test('an ambiguous removal with a surviving owned object retries only after a fresh ownership readback', async () => {
  const fixture = dockerFixture();
  fixture.loseRemovalResponse(true);
  await withOwnedGoldenService(async () => {}, fixture);
  assert.equal(fixture.exists(), false);
  const removals = fixture.calls.flatMap((call, index) => (call[0] === 'rm' ? [index] : []));
  assert.equal(removals.length, 2);
  for (const index of removals) {
    assert.equal(fixture.calls[index - 1][0], 'inspect');
    assert.equal(fixture.calls[index].at(-1), 'a'.repeat(64));
  }
});

test('an unrelated identity, name or image is never removed during reconciliation', async t => {
  for (const patch of [
    { id: 'c'.repeat(64) },
    { name: '/unrelated-service' },
    { image: `sha256:${'c'.repeat(64)}` },
    { reference: 'unrelated:latest' },
  ]) {
    await t.test(Object.keys(patch)[0], async () => {
      const fixture = dockerFixture();
      await assert.rejects(
        withOwnedGoldenService(async () => fixture.change(patch), fixture),
        /ownership readback changed/
      );
      assert.equal(fixture.exists(), true);
      assert.equal(fixture.calls.filter(call => call[0] === 'rm').length, 0);
    });
  }
});
