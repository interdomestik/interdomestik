import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { runStagingPg17FreshRelease } from '../src/staging-pg17-migration-runner';
import { TEST_CA_PEM } from './seed-tls-ca.fixture';

const approvedRef = 'a'.repeat(20);
const anotherRef = 'b'.repeat(20);
const targetPolicy = {
  approvedRef,
  productionRef: 'c'.repeat(20),
  legacyStagingRef: 'd'.repeat(20),
  currentPreviewRef: 'e'.repeat(20),
  connectionAuthority: {
    environmentClass: 'supabase_direct' as const,
    endpointSha256: '0'.repeat(64),
    caSha256: '0'.repeat(64),
    receiptSha256: '0'.repeat(64),
    expectedRolsuper: false,
    expectedRolbypassrls: true,
  },
};
const request = {
  requestedRef: approvedRef,
  databaseUrl: `postgresql://postgres:fixture-password@db.${approvedRef}.supabase.co:5432/postgres`,
  caPemBase64: Buffer.from(TEST_CA_PEM).toString('base64'),
  signal: new AbortController().signal,
};

async function expectRefusal(
  code: string,
  changes: Partial<typeof request> = {},
  policy = targetPolicy
) {
  const value = await runStagingPg17FreshRelease({ ...request, ...changes }, policy);
  assert.deepEqual(value, { ok: false, error: { code } });
}

test('requires an exact independently allowed ref and every deny pin', async () => {
  await expectRefusal('STAGING_PG17_TARGET_REJECTED', { requestedRef: anotherRef });
  await expectRefusal('STAGING_PG17_TARGET_REJECTED', {}, { ...targetPolicy, productionRef: '' });
  for (const ref of [
    targetPolicy.productionRef,
    targetPolicy.legacyStagingRef,
    targetPolicy.currentPreviewRef,
  ]) {
    await expectRefusal(
      'STAGING_PG17_TARGET_REJECTED',
      { requestedRef: ref },
      { ...targetPolicy, approvedRef: ref }
    );
  }
});

test('confines the admin connection to the direct reviewed ref and postgres login/database', async () => {
  for (const databaseUrl of [
    request.databaseUrl.replace(approvedRef, anotherRef),
    request.databaseUrl.replace('postgres:fixture', 'runtime:fixture'),
    request.databaseUrl.replace(/\/postgres$/u, '/other'),
  ]) {
    await expectRefusal('STAGING_PG17_ENDPOINT_REJECTED', { databaseUrl });
  }
  await expectRefusal('STAGING_PG17_CONFIG_REJECTED', { caPemBase64: '' });
  await expectRefusal(
    'STAGING_PG17_AUTHORITY_REJECTED',
    {},
    {
      ...targetPolicy,
      connectionAuthority: { ...targetPolicy.connectionAuthority, expectedRolsuper: true },
    }
  );
  await expectRefusal('ADMIN_DB_PREFLIGHT_AUTHORITY_REJECTED');
});

test('a request cannot replace the independent endpoint and CA authority', async () => {
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  const selfSigned = {
    environmentClass: 'supabase_direct' as const,
    endpointSha256: digest(`db.${approvedRef}.supabase.co:5432`),
    caSha256: digest(TEST_CA_PEM),
    expectedRolsuper: false,
    expectedRolbypassrls: true,
  };
  const spoofed = {
    ...request,
    authority: { ...selfSigned, receiptSha256: digest(JSON.stringify(selfSigned)) },
  };
  assert.deepEqual(await runStagingPg17FreshRelease(spoofed, targetPolicy), {
    ok: false,
    error: { code: 'ADMIN_DB_PREFLIGHT_AUTHORITY_REJECTED' },
  });
});
