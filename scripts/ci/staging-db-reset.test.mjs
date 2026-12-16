import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { claimRecovery } from './runtime-attestation/a1-control-client.mjs';
import { claimReset, claimResetReader } from './staging-db-reset-control.mjs';
import { catalogSha256, resetManifest, resetSealBindings, stagingResetAdmission } from './staging-db-reset.mjs';
import { dispatch, fixture, hash, now, target } from './fixtures/staging-db-reset.fixture.mjs';

const sha = dispatch.GITHUB_SHA;
test('only the exact first-attempt main dispatch can reach the manifest disposition', () => {
  for (const variables of [
    { GITHUB_REPOSITORY: 'unrelated/repo' },
    { GITHUB_EVENT_NAME: 'pull_request_target' },
    { GITHUB_REF: 'refs/heads/unreviewed' },
    { GITHUB_WORKFLOW_REF: 'untrusted' },
    { GITHUB_RUN_ATTEMPT: '2' },
    { STAGING_RESET_APPROVED_HEAD: 'b'.repeat(40) },
    { GITHUB_SHA: 'main', STAGING_RESET_APPROVED_HEAD: 'main' },
  ]) {
    assert.equal(stagingResetAdmission({ ...dispatch, ...variables }), 'RESET_DISPATCH_REFUSED');
  }
});
test('other refs and drift refuse, and the sealed snapshot cannot activate dispatch', () => {
  for (const wrongRef of ['xjyseqtfuxcuviiankhy', 'exampleproduction0x', '', undefined]) {
    assert.equal(
      stagingResetAdmission({ ...dispatch, STAGING_RESET_PROJECT_REF: wrongRef }),
      'RESET_TARGET_REFUSED'
    );
  }
  assert.equal(
    stagingResetAdmission({ ...dispatch, STAGING_RESET_MANIFEST_SHA256: 'f'.repeat(64) }),
    'RESET_MANIFEST_DRIFT'
  );
  assert.equal(
    stagingResetAdmission({ ...dispatch, STAGING_RESET_FORCE: 'yes' }),
    'RESET_MANIFEST_HOLD'
  );
});
test('catalog seal normalizes object key order and preserves array order and Unicode', () => {
  const catalog = { a: [{ z: 'ç', a: 'ë' }, { a: 2 }], b: null };
  assert.equal(
    catalogSha256(catalog),
    catalogSha256({ b: null, a: [{ a: 'ë', z: 'ç' }, { a: 2 }] })
  );
  assert.notEqual(catalogSha256(catalog), catalogSha256({ ...catalog, a: catalog.a.toReversed() }));
});
test('protected workflow has only the staged no-credential admission path', () => {
  const path = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../.github/workflows/staging-db-reset.yml'
  );
  const source = readFileSync(path, 'utf8');
  const workflow = yaml.load(source);
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  const job = workflow.jobs['staging-reset'];
  assert.deepEqual(job.environment, { name: 'staging' });
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.equal(job.steps[0].with['persist-credentials'], false);
  assert.equal(job.steps[1].run, 'node scripts/ci/staging-db-reset-dispatch.mjs');
  assert.doesNotMatch(source, /secrets\.|(DATABASE|SUPABASE)_/u);
});
const registration = { pid: 101, backendStart: '1800000000.000001', xid8: '488' };
test('invalid dispatch, checkout, job, actor, target, expiry and changed local pins refuse before OIDC', async () => {
  const remote = fixture();
  for (const override of [{ GITHUB_RUN_ID: '101' }, { GITHUB_RUN_ATTEMPT: '2' },
    { GITHUB_JOB: 'other' }, { GITHUB_ACTOR: 'other' }, { GITHUB_WORKFLOW_REF: 'other' },
    { GITHUB_WORKFLOW_SHA: 'b'.repeat(40) }, { GITHUB_SHA: 'b'.repeat(40) }]) {
    await assert.rejects(claimReset(remote.writer({}, override)), /RESET_(APPROVAL|DISPATCH)_REFUSED/u);
  }
  for (const override of [{ expiresAt: new Date(now()).toISOString() }, { reviewer: 'operator' },
    { projectRef: 'other' }, { exportSha256: hash('other') }, { journalSha256: hash('other') },
    { ledgerSha256: hash('other') }, { sqlSha256: hash('other') }, { targetSha256: hash('other') }]) {
    await assert.rejects(claimReset(remote.writer(override)), /RESET_APPROVAL_REFUSED/u);
  }
  assert.deepEqual(remote.calls, []);
});
test('lost reservation acknowledgment retires the runner and verifies rollback with zero executor grants', async () => {
  const remote = fixture();
  remote.failures.set('reserve', true);
  await assert.rejects(claimReset(remote.writer()), /A1_CONTROL_UNAVAILABLE/u);
  assert.match(remote.disk.record.providerAdmissionId, /^[a-f0-9-]{36}$/u);
  assert.deepEqual(remote.calls, ['reserve']);
  const restored = { ...target, systemIdentifier: '7888000000000000001' };
  const afterRestore = remote.writer({ approvalId: 'different', targetSha256: catalogSha256(restored) });
  await assert.rejects(claimReset({ ...afterRestore, target: restored }));
  const reader = await claimResetReader(remote.reader());
  assert.deepEqual(reader.basis, { xid8: null, durableOutcome: null, postStateSha256: null });
  const receipt = await reader.finish({ state: 'ROLLED_BACK_VERIFIED_HOLD', xid8: null,
    stateSha256: hash('preState'), resolution: 'pre-registration' });
  assert.equal(receipt.state, 'ROLLED_BACK_VERIFIED_HOLD');
  assert.equal(remote.calls.includes('executor-lease'), false);
  assert.equal(remote.disk.record.fenceActive, true);
  assert.ok(remote.disk.consumed.has('reset-once'));
  assert.ok(remote.disk.usedRuns.has('100'));
});
test('competing approvals and a repeated run issue only one executor credential', async () => {
  const remote = fixture();
  const results = await Promise.allSettled([claimReset(remote.writer()), claimReset(remote.writer()),
    claimReset(remote.writer({ approvalId: 'second' }))]);
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(remote.calls.filter(name => name === 'executor-lease').length, 1);
});
test('uncertain issuance never issues again and requires positive provider evidence', async () => {
  const remote = fixture();
  remote.failures.set('executor-lease', true);
  await assert.rejects(claimReset(remote.writer()));
  for (const proof of [{ issuanceHistoryComplete: false }, { executorExited: false },
    { executorRevoked: false }, { executorExitSha256: null }, { fenceActive: false },
    { primaryLineageSha256: hash('other') }, { preStateSha256: hash('other') }]) {
    remote.receipts.reconcile = proof;
    await assert.rejects(claimResetReader(remote.reader()), /RESET_CONTROL_REFUSED/u);
    assert.equal(remote.calls.includes('reader-lease'), false);
  }
  remote.receipts.reconcile = {};
  const fields = Object.keys(resetSealBindings(remote.reader().packet)).filter(key => key.endsWith('Sha256'));
  for (const field of fields) await assert.rejects(claimResetReader(remote.reader({ [field]: hash('other') })));
  const reader = await claimResetReader(remote.reader());
  await reader.finish({ state: 'ROLLED_BACK_VERIFIED_HOLD', xid8: null,
    stateSha256: hash('preState'), resolution: 'pre-registration' });
  assert.equal(remote.calls.filter(name => name === 'executor-lease').length, 1);
});
test('uncertain registration uses durable XID and retired writer cannot advance', async () => {
  const remote = fixture();
  const writer = await claimReset(remote.writer());
  remote.failures.set('transition', 'EXECUTING');
  await assert.rejects(writer.controller.register(registration));
  await assert.rejects(writer.controller.preState(hash('preState')));
  const reader = await claimResetReader(remote.reader());
  assert.equal(reader.basis.xid8, '488');
  await assert.rejects(writer.controller.outcome('OUTCOME_UNKNOWN'));
  await reader.finish({ state: 'ROLLED_BACK_VERIFIED_HOLD', xid8: '488',
    stateSha256: hash('preState'), resolution: 'registered-xid' });
});
test('verified commit publication waits for reader exit and binds both leases and the sealed commit', async () => {
  const remote = fixture();
  const writer = await claimReset(remote.writer());
  await writer.controller.register(registration);
  await writer.controller.preState(hash('preState'));
  await writer.controller.committing(hash('postState'));
  await writer.controller.outcome('COMMITTED_UNVERIFIED_HOLD');
  await writer.finish();
  const reader = await claimResetReader(remote.reader());
  const result = await reader.finish({ state: 'COMMITTED_VERIFIED_HOLD', xid8: '488',
    stateSha256: hash('postState'), resolution: 'registered-xid' });
  assert.match(result.resetReadbackSha256, /^[a-f0-9]{64}$/u);
  assert.equal(remote.disk.record.reset.xid8, '488');
  assert.equal(remote.disk.record.reset.executorExitSha256, hash('executor exit'));
  assert.equal(remote.disk.record.reset.readerExitSha256, hash('reader exit'));
  assert.deepEqual(remote.calls.slice(-2), ['revoke-reader', 'publish-readback']);
  await assert.rejects(reader.finish());
  const record = remote.disk.record;
  const approval = { ...remote.reader().packet, resetReadbackSha256: result.resetReadbackSha256 };
  const text = JSON.stringify(approval);
  const env = { ...remote.reader().env, A1_RUNTIME_APPROVAL: text };
  const version = { outcomeVersion: String(record.version) };
  const fetchImpl = url => {
    if (url.hostname === 'token.actions.githubusercontent.com') return Response.json({ value: 'oidc.token.proof' });
    if (url.pathname.endsWith('/outcome')) return Response.json({ ...approval, ...target, ...record, ...version,
      executorExited: true, readerExited: true });
    return Response.json({ ...record, ...version, approvalSha256: hash(text),
      expiresAt: approval.expiresAt, provisionerUrl: 'fixture' }, { status: 201 });
  };
  const provisioner = await claimRecovery({ env, approval, reset: record.reset, target, now, fetchImpl });
  assert.equal(provisioner.provisionerUrl, 'fixture');
});

test('both leases refuse an inactive fence, even with matching reservation, version and role', async () => {
  const executor = fixture();
  executor.receipts['executor-lease'] = { fenceActive: false };
  await assert.rejects(claimReset(executor.writer()), /RESET_CONTROL_REFUSED/u);
  assert.equal(executor.disk.record.issuance, 'revoked-and-exited');

  const readback = fixture();
  await claimReset(readback.writer());
  readback.receipts['reader-lease'] = { fenceActive: false };
  await assert.rejects(claimResetReader(readback.reader()), /RESET_CONTROL_REFUSED/u);
  assert.equal(readback.disk.readerIssuance, 'revoked-and-exited');
});

test('bad provenance after issuance revokes both rejected credentials', async () => {
  const remote = fixture();
  remote.receipts['executor-lease'] = { provenanceKeyHex: '5'.repeat(64) };
  await assert.rejects(claimReset(remote.writer()), /RESET_CONTROL_REFUSED/u);
  assert.equal(remote.calls.at(-1), 'revoke-executor');
  assert.equal(remote.disk.record.issuance, 'revoked-and-exited');

  remote.receipts['reader-lease'] = { provenanceKeyHex: '5'.repeat(64) };
  await assert.rejects(claimResetReader(remote.reader()), /RESET_CONTROL_REFUSED/u);
  assert.equal(remote.calls.at(-1), 'revoke-reader');
  assert.equal(remote.disk.readerIssuance, 'revoked-and-exited');
});

for (const mode of ['executor', 'reader']) {
  for (const failure of ['oversized provenance', 'invalid JSON', 'receipt timeout']) {
    test(`${mode} revokes by admission reference after ${failure}`, async t => {
      const remote = fixture();
      const operation = `${mode}-lease`;
      const issuance = () => mode === 'executor' ? remote.disk.record.issuance : remote.disk.readerIssuance;
      if (failure === 'oversized provenance') {
        remote.receipts[operation] = { provenanceKeyHex: '5'.repeat(24000) };
      } else if (failure === 'invalid JSON') {
        remote.receipts[operation] = status => new Response('{', { status });
      } else {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        remote.receipts[operation] = () => {
          t.mock.timers.tick(10000);
          return new Promise(() => {});
        };
      }
      const claim = () => mode === 'executor' ? claimReset(remote.writer()) : claimResetReader(remote.reader());
      if (mode === 'reader') await claimReset(remote.writer());
      await assert.rejects(claim(), /A1_CONTROL_UNAVAILABLE/u);
      assert.equal(issuance(), 'revoked-and-exited');
      assert.deepEqual(remote.calls.slice(-2), [operation, `revoke-${mode}`]);
      assert.equal(remote.calls.filter(call => call === operation).length, 1);
    });
  }
}

test('readback refuses a dispatch for a different reservation before reconciliation', async () => {
  const remote = fixture();
  await claimReset(remote.writer());
  const callsBefore = remote.calls.slice();
  await assert.rejects(
    claimResetReader(remote.reader({}, { STAGING_RESET_RESERVATION_REF: 'reservation-2' })),
    /RESET_APPROVAL_REFUSED/u
  );
  assert.deepEqual(remote.calls, callsBefore);
  assert.equal(remote.disk.record.runnerRetired, undefined);
  assert.equal(remote.disk.readerIssuance, 'not-issued');
});

for (const [operation, error] of [
  ['revoke-reader', /RESET_CONTROL_REFUSED/u],
  ['publish-readback', /A1_CONTROL_UNAVAILABLE/u],
]) {
  test(`a fence lost at ${operation} keeps the commit unverified after reader revocation`, async () => {
    const remote = fixture();
    const writer = await claimReset(remote.writer());
    await writer.controller.register(registration);
    await writer.controller.preState(hash('preState'));
    await writer.controller.committing(hash('postState'));
    await writer.controller.outcome('COMMITTED_UNVERIFIED_HOLD');
    await writer.finish();
    const approved = remote.reader();
    const reader = await claimResetReader({ ...approved, fetchImpl(url, request) {
      if (url.pathname.endsWith(`/${operation}`)) remote.disk.record.fenceActive = false;
      return approved.fetchImpl(url, request);
    } });
    await assert.rejects(reader.finish({ state: 'COMMITTED_VERIFIED_HOLD', xid8: '488',
      stateSha256: hash('postState'), resolution: 'registered-xid' }), error);
    assert.equal(remote.calls.at(-1), operation);
    assert.equal(remote.disk.readerIssuance, 'revoked-and-exited');
    assert.equal(remote.disk.record.state, 'COMMITTED_UNVERIFIED_HOLD');
  });
}
