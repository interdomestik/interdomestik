import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveE2eRuntimeUrl } from '../e2e-runtime-role.mjs';
import { assertCodeLoginProofTargets } from './code-login-proof-targets.mjs';

const lease = {
  databaseUrl: 'postgresql://postgres:synthetic@127.0.0.1:55431/interdomestik_test',
  appOrigin: 'http://127.0.0.1:4300',
  smtpHost: '127.0.0.1',
  smtpPort: 11025,
  mailpitOrigin: 'http://127.0.0.1:18025',
};
const runtime = resolveE2eRuntimeUrl(lease.databaseUrl);
const env = {
  DATABASE_URL: lease.databaseUrl,
  E2E_DATABASE_URL: lease.databaseUrl,
  DATABASE_URL_RLS: runtime,
  E2E_DATABASE_URL_RLS: runtime,
  E2E_SERVER_DATABASE_URL_RLS: runtime,
  NEXT_PUBLIC_APP_URL: lease.appOrigin,
  BETTER_AUTH_URL: lease.appOrigin,
  E2E_SMTP_HOST: lease.smtpHost,
  E2E_SMTP_PORT: String(lease.smtpPort),
  E2E_MAILPIT_API: lease.mailpitOrigin,
  E2E_OTP_PROOF_REQUIRED: '1',
};

test('the configured children can use only the same exact disposable service endpoints', () => {
  assert.doesNotThrow(() => assertCodeLoginProofTargets(env, lease));
  for (const overrides of [
    { E2E_DATABASE_URL: lease.databaseUrl.replace('127.0.0.1', 'shared.example.test') },
    { E2E_DATABASE_URL: lease.databaseUrl.replace(':55431/', ':55432/') },
    { E2E_SERVER_DATABASE_URL_RLS: lease.databaseUrl.replace('/interdomestik_test', '/other') },
    { DATABASE_URL: lease.databaseUrl + '?host=external.example.test' },
    { E2E_SERVER_DATABASE_URL_RLS: lease.databaseUrl },
    { DATABASE_URL_RLS: undefined },
    { E2E_DATABASE_URL_RLS: lease.databaseUrl },
    { PGHOSTADDR: '192.0.2.10' },
    { BETTER_AUTH_URL: 'http://127.0.0.1:4301' },
    { IDA_HOST: 'shared.example.test:4300' },
    { BETTER_AUTH_TRUSTED_ORIGINS: 'http://127.0.0.1:4300,https://shared.example.test' },
    { E2E_MAILPIT_API: lease.mailpitOrigin + '/another-mail-catcher' },
    { E2E_SMTP_HOST: 'external.example.test' },
    { E2E_SMTP_PORT: '1025' },
    { E2E_OTP_PROOF_REQUIRED: '' },
    { RESEND_API_KEY: 'external-mail-provider' },
  ]) {
    assert.throws(
      () => assertCodeLoginProofTargets({ ...env, ...overrides }, lease),
      /Code-login proof refused/u
    );
  }
});

test('canonical tenant aliases stay on the leased application port', () => {
  assert.doesNotThrow(() =>
    assertCodeLoginProofTargets(
      {
        ...env,
        IDA_HOST: 'ida.localhost:4300',
        KS_HOST: 'ks.127.0.0.1.nip.io:4300',
        BETTER_AUTH_TRUSTED_ORIGINS: 'http://127.0.0.1:4300,http://ida.localhost:4300',
      },
      lease
    )
  );
});

test('a caller cannot turn a shared or remote service into a disposable lease', () => {
  assert.throws(() => assertCodeLoginProofTargets(env), /Code-login proof refused/u);
  assert.throws(
    () =>
      assertCodeLoginProofTargets(env, { ...lease, mailpitOrigin: 'https://remote.example.test' }),
    /Code-login proof refused/u
  );
  assert.throws(
    () => assertCodeLoginProofTargets(env, { ...lease, databaseUrl: 'postgres://bad@localhost' }),
    /Code-login proof refused/u
  );
});
