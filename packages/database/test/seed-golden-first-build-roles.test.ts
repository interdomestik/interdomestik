import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { Socket } from 'node:net';
import test, { type TestContext } from 'node:test';

const names = ['anon', 'authenticated', 'service_role'];
const safeRoles = names.map(rolname => ({
  rolname,
  rolcanlogin: false,
  rolsuper: false,
  rolbypassrls: rolname === 'service_role',
}));
const versionQuery = 'show server_version_num';
const roleQuery =
  'select rolname, rolcanlogin, rolsuper, rolbypassrls ' +
  'from pg_catalog.pg_roles where rolname::text = any(?::text[])';
const driverModule = 'seed-scratch-test:driver';
const child = globalThis as typeof globalThis & { seedScratchTestDriver?: () => unknown };

test('the scratch fixture checks PostgreSQL 17 API roles before creating a database', async t => {
  const previousEnv = process.env;
  process.env = { NODE_ENV: 'test', DATABASE_URL: 'postgres://fixture@127.0.0.1:1/postgres' };
  const network = t.mock.method(Socket.prototype, 'connect', () => {
    assert.fail('Unexpected socket');
  });
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'postgres') return { url: driverModule, shortCircuit: true };
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url !== driverModule) return nextLoad(url, context);
      return {
        format: 'commonjs',
        shortCircuit: true,
        source: 'module.exports = () => globalThis.seedScratchTestDriver();',
      };
    },
  });
  t.after(() => {
    hooks.deregister();
    delete child.seedScratchTestDriver;
    process.env = previousEnv;
  });
  const { withSeedScratch } = await import('./pg16/seed-golden-first-build.fixture');

  async function check(
    scenario: TestContext,
    version: '160011' | '170008',
    roles: typeof safeRoles,
    refusedRole?: string
  ) {
    const statements: string[] = [];
    const creationStopped = new Error('Probe stops at scratch database creation');
    const unsafe = scenario.mock.fn((_statement: string) => Promise.reject(creationStopped));
    const end = scenario.mock.fn(async () => {});
    child.seedScratchTestDriver = () =>
      Object.assign(
        (parts: TemplateStringsArray, ...parameters: unknown[]) => {
          const statement = parts.join('?').replace(/\s+/gu, ' ').trim();
          statements.push(statement);
          if (statement === versionQuery) return Promise.resolve([{ server_version_num: version }]);
          assert.equal(statement, roleQuery);
          assert.deepEqual(parameters, [names]);
          return Promise.resolve(roles);
        },
        { unsafe, end }
      );
    const work = scenario.mock.fn(() =>
      Promise.resolve().then(() => assert.fail('Probe opened a scratch database'))
    );
    await assert.rejects(withSeedScratch(work), {
      message: refusedRole
        ? `Missing or unsafe PostgreSQL 17 scratch API role ${refusedRole}`
        : creationStopped.message,
    });

    assert.deepEqual(
      statements,
      version.startsWith('17') ? [versionQuery, roleQuery] : [versionQuery]
    );
    assert.equal(unsafe.mock.callCount(), refusedRole ? 0 : 1);
    if (!refusedRole) {
      assert.match(unsafe.mock.calls[0].arguments[0], /^create database "seed_b2_[a-f0-9]{12}"$/u);
    }
    assert.equal(work.mock.callCount(), 0);
    assert.equal(end.mock.callCount(), 1);
  }

  for (const role of safeRoles) {
    await t.test(`refuses missing ${role.rolname}`, scenario =>
      check(
        scenario,
        '170008',
        safeRoles.filter(row => row !== role),
        role.rolname
      )
    );
    for (const [attribute, value] of [
      ['rolcanlogin', true],
      ['rolsuper', true],
      ['rolbypassrls', !role.rolbypassrls],
    ] as const) {
      const unsafeRoles = safeRoles.map(row =>
        row === role ? { ...row, [attribute]: value } : row
      );
      await t.test(`refuses unsafe ${role.rolname} ${attribute}`, scenario =>
        check(scenario, '170008', unsafeRoles, role.rolname)
      );
    }
  }
  await t.test('admits all three safe PostgreSQL 17 roles', scenario =>
    check(scenario, '170008', safeRoles)
  );
  await t.test('does not require PostgreSQL 16 API roles', scenario =>
    check(scenario, '160011', [])
  );
  assert.equal(network.mock.callCount(), 0);
});
