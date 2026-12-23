import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { catalogSha256, resetManifest, resetSealBindings } from '../staging-db-reset.mjs';

const sha = 'a'.repeat(40);
export const dispatch = {
  GITHUB_REPOSITORY: 'interdomestik/interdomestik',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_WORKFLOW_REF:
    'interdomestik/interdomestik/.github/workflows/staging-db-reset.yml@refs/heads/main',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_SHA: sha,
  STAGING_RESET_APPROVED_HEAD: sha,
  STAGING_RESET_MANIFEST_SHA256: resetManifest.exportSha256,
  STAGING_RESET_PROJECT_REF: resetManifest.projectRef,
};

export const now = () => 1800000000000;
export const hash = text => createHash('sha256').update(text).digest('hex');
const hexKey = '4'.repeat(64);
const url = new URL(`postgresql://postgres@db.${resetManifest.projectRef}.supabase.co:5432/postgres`);
export const target = Object.freeze({
  projectRef: resetManifest.projectRef,
  host: url.hostname, port: Number(url.port), database: url.pathname.slice(1),
  databaseOid: '11111', systemIdentifier: '7888000000000000000', timeline: 1, caFingerprint: hash('ca'),
  executor: { name: url.username, oid: '20000' }, reader: { name: 'reset_reader', oid: '20001' },
});
function options(mode = 'executor', extra = {}, envExtra = {}) {
  const reader = mode === 'reader';
  const workflow = reader
    ? dispatch.GITHUB_WORKFLOW_REF.replace('staging-db-reset.yml', 'staging-db-reset-readback.yml')
    : dispatch.GITHUB_WORKFLOW_REF;
  const journal = { journalSha256: hash('journal'), ledgerSha256: hash('ordered'), sqlSha256: hash('sql') };
  const packet = {
    repository: dispatch.GITHUB_REPOSITORY, workflow, job: reader ? 'staging-reset-readback' : 'staging-reset',
    head: sha, resetHead: sha, runId: reader ? '120' : '100', attempt: 1, operator: 'operator',
    reviewer: 'reviewer', approvalId: reader ? 'read-once' : 'reset-once',
    expiresAt: new Date(now() + 300000).toISOString(), projectRef: target.projectRef,
    targetSha256: catalogSha256(target), markerState: 'absent', fenceGeneration: '7', ledgerCount: 118,
    exportSha256: resetManifest.exportSha256, ...journal,
    ...Object.fromEntries(['catalog', 'preState', 'preservation', 'disposition', 'backup', 'restore',
      'primaryLineage', 'providerFence', 'authority', 'grantDefinition', 'marker'].map(field =>
      [field + 'Sha256', hash(field)])),
    provenanceKeySha256: hash(Buffer.from(hexKey, 'hex')),
    ...extra,
  };
  const env = {
    ...dispatch, GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW_REF: workflow, GITHUB_WORKFLOW_SHA: sha,
    GITHUB_JOB: packet.job, GITHUB_RUN_ID: reader ? '120' : '100',
    GITHUB_ACTOR: 'operator', GITHUB_TRIGGERING_ACTOR: 'operator',
    A1_CONTROL_ORIGIN: 'https://control.example.invalid',
    ACTIONS_ID_TOKEN_REQUEST_URL: 'https://token.actions.githubusercontent.com/example',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'fixture',
    ...(reader ? { STAGING_RESET_RESERVATION_REF: 'reservation-1' } : {}),
    ...envExtra,
  };
  return { env, packet, text: JSON.stringify(packet), head: sha, target, journal, now };
}

function closeExecutor(op, record, body, done) {
  const exit = { executorExited: true, executorRevoked: true, issuanceHistoryComplete: true,
    executorExitSha256: hash('executor exit') };
  if (op === 'reconcile') {
    record.runnerRetired = true;
    record.version++;
  } else {
    assert.equal(body.reservationRef, record.reservationRef);
    assert.equal(body.providerAdmissionId, record.providerAdmissionId);
    assert.equal(body.fenceGeneration, record.fenceGeneration);
    assert.equal(body.leaseId, undefined);
  }
  if (record.issuance === 'issued') record.issuance = 'revoked-and-exited';
  return done({ ...record, ...exit, packetSha256: hash(body.approval) });
}

export function fixture() {
  const disk = { consumed: new Set(), usedRuns: new Set(), record: null, readerIssuance: 'not-issued' };
  const calls = [];
  const failures = new Map();
  const receipts = {};
  const result = (body, status = 200) => new Response(JSON.stringify(body), { status });

  function reserve(body, approval, done) {
    if (disk.record || disk.consumed.has(approval.approvalId) || disk.usedRuns.has(approval.runId))
      return result({}, 409);
    disk.consumed.add(approval.approvalId);
    disk.usedRuns.add(approval.runId);
    disk.record = {
      reservationRef: 'reservation-1', active: true, protectedApproved: true, fenceActive: true,
      version: 1, resetBindingSha256: catalogSha256(resetSealBindings(approval)), providerAdmissionId: body.providerAdmissionId, fenceGeneration: approval.fenceGeneration,
      providerFenceSha256: approval.providerFenceSha256, packetSha256: hash(body.approval),
      preStateSha256: approval.preStateSha256, primaryLineageSha256: approval.primaryLineageSha256,
      head: approval.head, xid8: null, postStateSha256: null, state: 'RESERVED', issuance: 'not-issued',
    };
    return done(disk.record, 201);
  }

  function transition(record, body, done) {
    if (record.runnerRetired || record.version !== body.version || record.state !== body.from)
      return result({}, 409);
    Object.assign(record, body.evidence, { state: body.state, evidenceSha256: body.evidenceSha256, version: record.version + 1 });
    if (failures.get('transition') === body.state) throw new Error('transition acknowledgment lost');
    return done(record);
  }

  function issueLease(op, record, approval, done) {
    if (op === 'executor-lease') {
      if (record.issuance !== 'not-issued' || record.runnerRetired) return result({}, 409);
      record.issuance = 'issued';
    } else {
      if (!record.runnerRetired) return result({}, 409);
      if (disk.consumed.has(approval.approvalId) || disk.usedRuns.has(approval.runId))
        return result({}, 409);
      disk.consumed.add(approval.approvalId);
      disk.usedRuns.add(approval.runId);
      disk.readerIssuance = 'issued';
    }
    return done({ ...record, leaseId: 'fixture-lease', expiresAt: approval.expiresAt, password: 'private-test',
      provenanceKeyHex: hexKey, roleOid: op === 'executor-lease' ? target.executor.oid : target.reader.oid }, 201);
  }

  function publishReadback(record, body, done) {
    if (body.active !== true || body.fenceActive !== true || record.fenceActive !== true ||
      body.providerFenceSha256 !== record.providerFenceSha256 ||
      body.fenceGeneration !== record.fenceGeneration || body.version !== record.version)
      return result({}, 409);
    Object.assign(record, { state: body.readback.state, resetReadbackSha256: body.readbackSha256,
      reset: body.reset, version: record.version + 1 });
    return done(record);
  }

  function restart() {
    return (url, request) => {
      if (url.hostname === 'token.actions.githubusercontent.com') return result({ value: 'oidc.token.proof' });
      const op = url.pathname.split('/').at(-1);
      const body = JSON.parse(request.body);
      const approval = JSON.parse(body.approval);
      calls.push(op);
      const done = (value, status) => {
        if (failures.get(op) === true) throw new Error('receipt lost');
        const receipt = receipts[op];
        if (typeof receipt === 'function') return receipt(status);
        return result({ ...value, ...receipt }, status);
      };
      if (op === 'reserve') return reserve(body, approval, done);
      const record = disk.record;
      if (op === 'transition') return transition(record, body, done);
      if (op === 'reconcile' || op === 'revoke-executor') return closeExecutor(op, record, body, done);
      if (op === 'executor-lease' || op === 'reader-lease') return issueLease(op, record, approval, done);
      if (op === 'revoke-reader') {
        assert.equal(body.reservationRef, record.reservationRef);
        assert.equal(body.providerAdmissionId, record.providerAdmissionId);
        assert.equal(body.fenceGeneration, record.fenceGeneration);
        assert.equal(body.version, record.version);
        assert.equal(disk.readerIssuance, 'issued');
        disk.readerIssuance = 'revoked-and-exited';
        assert.ok(body.leaseId === undefined || body.leaseId === 'fixture-lease');
        return done({ ...record, leaseId: 'fixture-lease', readerRevoked: true, readerExited: true,
          readerExitSha256: hash('reader exit') });
      }
      if (op === 'publish-readback') return publishReadback(record, body, done);
      assert.fail(op);
    };
  }
  const writer = (extra, envExtra) => ({ ...options('executor', extra, envExtra), fetchImpl: restart() });
  const reader = (extra, envExtra) => ({
    ...options('reader', { reservationRef: 'reservation-1', ...extra }, envExtra), fetchImpl: restart(),
  });
  return { disk, calls, failures, receipts, writer, reader };
}
