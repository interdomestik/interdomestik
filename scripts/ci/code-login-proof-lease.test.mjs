import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { codeLoginProofLease } from './code-login-proof-lease.mjs';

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
      'docker.io/library/postgres:17.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7',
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
