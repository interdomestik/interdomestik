import assert from 'node:assert/strict';
import test from 'node:test';
import {
  withGoldenSuiteRoles,
  type GoldenRole,
  type GoldenRoleReceipt,
} from './pg/seed-golden-suite-lifecycle';

const safeRoles = (): GoldenRole[] =>
  ['anon', 'authenticated', 'service_role'].map((name, i) => ({
    oid: String(100 + i),
    name,
    login: false,
    superuser: false,
    bypass: name === 'service_role',
    createDb: false,
    createRole: false,
    replication: false,
    inherit: true,
    memberships: 0,
  }));

function fixture(initial: GoldenRole[] = []) {
  let roles = initial;
  const calls: string[] = [];
  const client = {
    async checkVersion() {
      calls.push('version');
    },
    async lock() {
      calls.push('lock');
      return true;
    },
    async unlock() {
      calls.push('unlock');
    },
    async read() {
      calls.push('read');
      return structuredClone(roles);
    },
    async create(capture: (rows: GoldenRole[]) => GoldenRoleReceipt) {
      calls.push('create');
      const previous = roles;
      try {
        roles = safeRoles();
        const receipt = capture(await client.read());
        calls.push('commit');
        return receipt;
      } catch (error) {
        roles = previous;
        calls.push('rollback');
        throw error;
      }
    },
    async drop() {
      calls.push('drop');
      roles = [];
    },
  };
  return {
    client,
    calls,
    setRoles(value: GoldenRole[]) {
      roles = value;
    },
  };
}

test('golden roles exist only inside the joined suite lifetime', async () => {
  const f = fixture();
  const value = await withGoldenSuiteRoles(f.client, async () => {
    f.calls.push('tests');
    assert.deepEqual(await f.client.read(), safeRoles());
    return 42;
  });
  assert.equal(value, 42);
  assert.deepEqual(f.calls, [
    'version',
    'lock',
    'read',
    'create',
    'read',
    'commit',
    'tests',
    'read',
    'read',
    'drop',
    'read',
    'unlock',
  ]);
});

test('golden roles are removed after a failed child suite and its joined cleanup', async () => {
  const f = fixture();
  await assert.rejects(
    withGoldenSuiteRoles(f.client, async () => {
      throw new Error('child failed');
    }),
    /child failed/
  );
  assert.deepEqual(await f.client.read(), []);
  assert.ok(f.calls.indexOf('drop') < f.calls.indexOf('unlock'));
});

test('pre-existing safe, partial and unsafe trios refuse without any role write', async t => {
  for (const roles of [
    safeRoles(),
    safeRoles().slice(0, 1),
    safeRoles().map(role => ({ ...role, login: true })),
  ]) {
    await t.test(JSON.stringify(roles.map(role => [role.name, role.login])), async () => {
      const f = fixture(roles);
      await assert.rejects(
        withGoldenSuiteRoles(f.client, async () => assert.fail('no child')),
        /must start without API roles/
      );
      assert.deepEqual(f.calls, ['version', 'lock', 'read', 'unlock']);
    });
  }
});

test('version and lock refusals cannot create roles or launch children', async () => {
  for (const refusal of ['version', 'lock']) {
    const f = fixture();
    if (refusal === 'version')
      f.client.checkVersion = async () => {
        throw new Error('version refused');
      };
    else f.client.lock = async () => false;
    await assert.rejects(
      withGoldenSuiteRoles(f.client, async () => assert.fail('no child')),
      /version refused|already in use/
    );
    assert.equal(f.calls.includes('create'), false);
    assert.equal(f.calls.includes('unlock'), false);
  }
});

test('role identity, posture or membership drift refuses cleanup instead of dropping changed roles', async t => {
  for (const patch of [{ oid: '999' }, { superuser: true }, { memberships: 1 }]) {
    await t.test(JSON.stringify(patch), async () => {
      const f = fixture();
      await assert.rejects(
        withGoldenSuiteRoles(f.client, async () => {
          f.setRoles(safeRoles().map((role, i) => (i === 0 ? { ...role, ...patch } : role)));
        }),
        /API role identities or posture changed/
      );
      assert.equal(f.calls.includes('drop'), false);
      assert.equal(f.calls.at(-1), 'unlock');
    });
  }
});

test('child and role cleanup failures remain visible together', async () => {
  const f = fixture();
  f.client.drop = async () => {
    throw new Error('cleanup failed');
  };
  await assert.rejects(
    withGoldenSuiteRoles(f.client, async () => {
      throw new Error('child failed');
    }),
    error => {
      assert.ok(error instanceof AggregateError);
      assert.deepEqual(
        error.errors.map(item => item.message),
        ['child failed', 'cleanup failed']
      );
      return true;
    }
  );
  assert.equal(f.calls.at(-1), 'unlock');
});

test('post-DDL capture, PID and posture failures roll back before cleanup can be armed', async t => {
  for (const reason of ['capture-query', 'capture-pid', 'capture-posture']) {
    await t.test(reason, async () => {
      const f = fixture();
      const normal = f.client.read;
      f.client.read = async () => {
        if (!f.calls.includes('create')) return normal();
        if (reason === 'capture-posture')
          return safeRoles().map(role => ({ ...role, login: true }));
        throw new Error(reason);
      };
      await assert.rejects(withGoldenSuiteRoles(f.client, async () => assert.fail('no child')));
      f.client.read = normal;
      assert.deepEqual(await f.client.read(), []);
      assert.equal(f.calls.includes('commit'), false);
      assert.equal(f.calls.includes('drop'), false);
      assert.ok(f.calls.includes('rollback'));
      assert.ok(f.calls.includes('unlock'));
    });
  }
});
