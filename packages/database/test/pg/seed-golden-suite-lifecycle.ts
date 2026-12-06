import assert from 'node:assert/strict';
import { withDisposableCleanup } from '../../src/disposable-client';

export type GoldenRole = {
  oid: string;
  name: string;
  login: boolean;
  superuser: boolean;
  bypass: boolean;
  createDb: boolean;
  createRole: boolean;
  replication: boolean;
  inherit: boolean;
  memberships: number;
};

export type GoldenRoleFixture = {
  checkVersion(): Promise<void>;
  lock(): Promise<boolean>;
  unlock(): Promise<void>;
  read(): Promise<GoldenRole[]>;
  create(): Promise<void>;
  drop(): Promise<void>;
};

const names = ['anon', 'authenticated', 'service_role'];

function verifyCreatedRoles(roles: GoldenRole[]) {
  assert.deepEqual(
    roles.map(role => role.name),
    names,
    'created exactly the API role trio'
  );
  for (const role of roles) {
    assert.match(role.oid, /^[1-9]\d*$/u, 'record the created role OID');
    assert.deepEqual(
      { ...role, oid: undefined, name: undefined },
      {
        oid: undefined,
        name: undefined,
        login: false,
        superuser: false,
        bypass: role.name === 'service_role',
        createDb: false,
        createRole: false,
        replication: false,
        inherit: true,
        memberships: 0,
      },
      'created API roles have only the approved synthetic posture'
    );
  }
}

/** The child joins all scratch cleanup before this scope removes its own cluster roles. */
export async function withGoldenSuiteRoles<T>(fixture: GoldenRoleFixture, work: () => Promise<T>) {
  await fixture.checkVersion();
  assert.equal(await fixture.lock(), true, 'golden fixture cluster is already in use');
  return withDisposableCleanup(
    async () => {
      assert.deepEqual(await fixture.read(), [], 'golden fixture must start without API roles');
      // Creation is one transaction: a partial trio never commits.
      await fixture.create();
      const created = await fixture.read();
      verifyCreatedRoles(created);
      return withDisposableCleanup(
        work,
        async () => {
          assert.deepEqual(await fixture.read(), created, 'API role identities or posture changed');
          // No CASCADE: a leaked scratch object or grant refuses cleanup instead of deleting it.
          await fixture.drop();
          assert.deepEqual(await fixture.read(), [], 'golden API roles are gone after cleanup');
        },
        'Golden suite and API role cleanup both failed'
      );
    },
    () => fixture.unlock(),
    'Golden suite and advisory unlock both failed'
  );
}
