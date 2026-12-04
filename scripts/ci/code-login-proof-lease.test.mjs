import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CODE_LOGIN_RUN_LABEL, codeLoginProofLease } from './code-login-proof-lease.mjs';
import { withCodeLoginProofServices } from './code-login-proof-services.mjs';

const postgres = 'a'.repeat(64);
const mailpit = 'b'.repeat(64);
const run = 'synthetic-15';
const env = {
  INTERDOMESTIK_CODE_LOGIN_PROOF_RUN: run,
  INTERDOMESTIK_CODE_LOGIN_PROOF_POSTGRES: postgres,
  INTERDOMESTIK_CODE_LOGIN_PROOF_MAILPIT: mailpit,
  NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:4300',
  PW_PORT: '4300',
};

function services() {
  const container = (Id, Image, bindings, Env = []) => ({
    Id,
    Config: { Image, Env, Labels: { 'org.interdomestik.code-login-proof.run': run } },
    HostConfig: { Tmpfs: Id === postgres ? { '/var/lib/postgresql/data': '' } : {} },
    Mounts: [],
    Path: Id === postgres ? 'docker-entrypoint.sh' : '/mailpit',
    Args: Id === postgres ? ['postgres'] : [],
    State: { Running: true, Health: { Status: 'healthy' } },
    NetworkSettings: {
      Ports: Object.fromEntries(
        bindings.map(([guest, host]) => [`${guest}/tcp`, [{ HostIp: '127.0.0.1', HostPort: host }]])
      ),
    },
  });
  return {
    [postgres]: container(
      postgres,
      'docker.io/library/postgres:16@sha256:ca0bd484cb98bf4b24eb1010e73fb3fcbd6714d240fbc1a10eea5b7dbecb641d',
      [[5432, '35432']],
      ['POSTGRES_DB=interdomestik_test', 'PGDATA=/var/lib/postgresql/data']
    ),
    [mailpit]: container(
      mailpit,
      'axllent/mailpit:v1.30.2@sha256:37a38e48e9338cd7e89dfeb487f37b02ebfcd9cb23111bed2d345e79d37d6dd6',
      [
        [1025, '31025'],
        [8025, '38025'],
      ]
    ),
  };
}

test('lease comes from the exact running owned containers and their loopback bindings', () => {
  const inspected = services();
  assert.deepEqual(
    codeLoginProofLease(env, id => inspected[id]),
    {
      run,
      databaseUrl: 'postgresql://127.0.0.1:35432/interdomestik_test',
      appOrigin: 'http://127.0.0.1:4300',
      mailpitOrigin: 'http://127.0.0.1:38025',
      smtpHost: '127.0.0.1',
      smtpPort: 31025,
    }
  );
});

test('refuses ambiguous or shared ownership, image, binding, or serving port', () => {
  for (const tamper of [
    pair => {
      pair[postgres].HostConfig.Tmpfs = {};
    },
    pair => {
      pair[postgres].Mounts.push({ Type: 'volume', Destination: '/var/lib/postgresql/data' });
    },
    pair => {
      pair[postgres].Config.Env.push('PGDATA=/data');
    },
    pair => {
      pair[mailpit].Mounts.push({ Type: 'bind', Destination: '/config' });
    },
    pair => {
      pair[mailpit].Config.Env.push('MP_SMTP_RELAY_CONFIG=/config/relay');
    },
    pair => {
      pair[mailpit].Args.push('--smtp-relay-all');
    },
    pair => {
      pair[postgres].Id = mailpit;
    },
    pair => {
      pair[postgres].Config.Labels['org.interdomestik.code-login-proof.run'] = 'other';
    },
    pair => {
      pair[mailpit].State.Running = false;
    },
    pair => {
      pair[mailpit].State.Health.Status = 'starting';
    },
    pair => {
      pair[mailpit].Config.Image = 'axllent/mailpit:latest';
    },
    pair => {
      pair[postgres].Config.Env.push('POSTGRES_DB=other');
    },
    pair => {
      pair[postgres].NetworkSettings.Ports['5432/tcp'][0].HostIp = '0.0.0.0';
    },
    pair => {
      pair[mailpit].NetworkSettings.Ports['8025/tcp'].push({
        HostIp: '127.0.0.1',
        HostPort: '58025',
      });
    },
  ]) {
    const inspected = services();
    tamper(inspected);
    assert.throws(() => codeLoginProofLease(env, id => inspected[id]), /disposable lease/);
  }
  const inspected = services();
  assert.throws(
    () => codeLoginProofLease({ ...env, PW_PORT: '4301' }, id => inspected[id]),
    /disposable lease/
  );
  assert.throws(
    () =>
      codeLoginProofLease({ ...env, INTERDOMESTIK_CODE_LOGIN_PROOF_POSTGRES: 'arbitrary' }, () =>
        assert.fail()
      ),
    /disposable lease/
  );
});

test('gate recheck refuses overridden Docker endpoints without exposing their values', () => {
  const cli = fileURLToPath(new URL('./code-login-proof-lease.mjs', import.meta.url));
  const remote = 'tcp://sentinel.invalid:2375';
  const result = spawnSync(process.execPath, [cli, '--verify'], {
    encoding: 'utf8',
    env: { DOCKER_HOST: remote, PATH: '/unavailable' },
  });
  assert.equal(result.status, 1, result.error?.message);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '[Gatekeeper] Disposable proof services could not be verified.\n');
});

test('pair provisions a labeled tmpfs database and Mailpit, then removes only its owned IDs', async () => {
  const bindings = { '5432/tcp': '35432', '1025/tcp': '31025', '8025/tcp': '38025' };
  const inspected = services();
  const calls = [];
  const launched = [postgres, mailpit];
  const failure = new Error('synthetic proof failure');
  await assert.rejects(
    () =>
      withCodeLoginProofServices(
        async (child, lease) => {
          assert.equal(lease.appPort, 4300);
          assert.equal(lease.run, child.INTERDOMESTIK_CODE_LOGIN_PROOF_RUN);
          assert.equal(child.PLAYWRIGHT, '1');
          assert.equal(child.IDENTITY_CODE_LOGIN, undefined);
          assert.equal(child.BETTER_AUTH_URL, 'http://127.0.0.1:4300');
          assert.equal(new URL(child.DATABASE_URL).port, '35432');
          assert.equal(new URL(child.DATABASE_URL).username, 'postgres');
          assert.equal(child.E2E_DATABASE_URL, child.DATABASE_URL);
          assert.notEqual(child.DATABASE_URL_RLS, child.DATABASE_URL);
          assert.equal(new URL(child.DATABASE_URL_RLS).username, 'interdomestik_e2e_runtime');
          assert.equal(child.E2E_DATABASE_URL_RLS, child.DATABASE_URL_RLS);
          assert.equal(child.E2E_SERVER_DATABASE_URL_RLS, child.DATABASE_URL_RLS);
          assert.equal(child.E2E_MAILPIT_API, 'http://127.0.0.1:38025');
          assert.ok(child.BETTER_AUTH_TRUSTED_ORIGINS.includes('http://ida.localhost:4300'));
          throw failure;
        },
        {
          env: { IDENTITY_CODE_LOGIN: 'unexpected' },
          appPort: async () => 4300,
          makeDocker: () => args => {
            calls.push(args);
            if (args[0] === 'run') {
              const id = launched.shift();
              const label = args[args.indexOf('--label') + 1].split('=')[1];
              inspected[id].Config.Labels['org.interdomestik.code-login-proof.run'] = label;
              return id;
            }
            if (args[0] === 'port') return `127.0.0.1:${bindings[args[2]]}`;
            return '';
          },
          makeInspector: () => id => inspected[id],
        }
      ),
    failure
  );
  assert.ok(calls.find(args => args[0] === 'run').includes('--tmpfs'));
  assert.deepEqual(calls.slice(-2), [
    ['rm', '--force', mailpit],
    ['rm', '--force', postgres],
  ]);
});

test('recovers an exact labeled container after its launch times out before returning an ID', async () => {
  const inspected = services();
  const calls = [];
  const signalListeners = Object.fromEntries(
    ['SIGINT', 'SIGTERM', 'SIGHUP'].map(signal => [signal, process.listenerCount(signal)])
  );
  inspected[mailpit].Config.Labels[CODE_LOGIN_RUN_LABEL] = 'foreign';
  await assert.rejects(
    withCodeLoginProofServices(() => assert.fail('proof ran after launch failure'), {
      appPort: async () => 4300,
      proofRun: run,
      makeInspector: () => id => inspected[id],
      makeDocker: () => args => {
        calls.push(args);
        if (args[0] === 'run') {
          for (const [signal, original] of Object.entries(signalListeners)) {
            assert.equal(process.listenerCount(signal), original + 1);
          }
          throw new Error('synthetic launch timeout');
        }
        if (args[0] === 'ps') return `${postgres}\n${mailpit}\nuntrusted-output`;
        return '';
      },
    }),
    /launch timeout/u
  );
  assert.deepEqual(
    calls.find(args => args[0] === 'ps'),
    ['ps', '--all', '--quiet', '--no-trunc', '--filter', `label=${CODE_LOGIN_RUN_LABEL}=${run}`]
  );
  assert.deepEqual(
    calls.filter(args => args[0] === 'rm'),
    [['rm', '--force', postgres]]
  );
  for (const [signal, original] of Object.entries(signalListeners)) {
    assert.equal(process.listenerCount(signal), original);
  }
});

test('only the lease-checked legacy seed child receives the setup alias before restricted app build', () => {
  const gatekeeper = readFileSync(new URL('../m4-gatekeeper.sh', import.meta.url), 'utf8');
  const leaseCheck = gatekeeper.indexOf('node scripts/ci/code-login-proof-lease.mjs --verify');
  const seed = gatekeeper.indexOf(
    'DATABASE_URL_RLS="$DATABASE_URL" REQUIRE_RLS_INTEGRATION=0 pnpm seed:e2e -- --reset'
  );
  const role = gatekeeper.indexOf(
    'proof_runtime_url="$(E2E_DATABASE_URL="$DATABASE_URL" node scripts/e2e-runtime-role-cli.mjs --print-url)"'
  );
  const compare = gatekeeper.indexOf('[[ "$proof_runtime_url" != "$DATABASE_URL_RLS" ]]');
  const build = gatekeeper.indexOf('pnpm --filter @interdomestik/web build');
  assert.ok(
    leaseCheck > 0 && leaseCheck < seed && seed < role && role < compare && compare < build
  );
  assert.ok(
    gatekeeper.slice(seed - 300, seed).includes('if [[ "$DISPOSABLE_PROOF" == "1" ]]; then')
  );
  assert.ok(
    gatekeeper
      .slice(compare, build)
      .includes(['else', '  pnpm seed:e2e -- --reset', 'fi'].join('\n'))
  );
});
