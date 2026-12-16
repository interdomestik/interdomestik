import { createHash, randomUUID } from 'node:crypto';
import { connectA1Control, isDigest } from './runtime-attestation/a1-control-client.mjs';
import {
  catalogSha256, matches, requireLive, requireReset, resetApproval, resetRef, resetSealBindings,
} from './staging-db-reset.mjs';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const terminal = ['COMMITTED_UNVERIFIED_HOLD', 'ROLLED_BACK_UNVERIFIED_HOLD', 'OUTCOME_UNKNOWN'];
const reconcilable = ['RESERVED', 'EXECUTOR_ADMISSION_PENDING', 'EXECUTING', 'COMMITTING', ...terminal];
const xidPattern = /^[1-9][0-9]{0,19}$/u;
const validXid = xid => typeof xid === 'string' && xidPattern.test(xid) &&
  BigInt(xid) >= 3n && BigInt(xid) <= 18446744073709551615n;

function binding(record) {
  const { reservationRef, providerAdmissionId, fenceGeneration, version } = record;
  requireReset(resetRef(reservationRef) && resetRef(providerAdmissionId) &&
    Number.isSafeInteger(version) && version > 0);
  return { reservationRef, providerAdmissionId, fenceGeneration };
}

async function acquireLease(issue, expected, { packet, deadline, now }, revoke) {
  let accepted = false;
  try {
    const response = await issue();
    const { leaseId, password, provenanceKeyHex } = response;
    const expiresAt = Date.parse(response.expiresAt);
    requireReset(matches(expected, response) && resetRef(leaseId) &&
      now() < expiresAt && expiresAt <= deadline &&
      typeof password === 'string' && password.length > 0 && password.length <= 512 &&
      isDigest(provenanceKeyHex) &&
      sha256(Buffer.from(provenanceKeyHex, 'hex')) === packet.provenanceKeySha256);
    accepted = true;
    return { leaseId, password, provenanceKeyHex, expiresAt };
  } finally {
    if (!accepted) await revoke();
  }
}

async function admit(options, mode) {
  const { env, fetchImpl, now = Date.now, text } = options;
  const target = structuredClone(options.target);
  const { packet, deadline } = resetApproval({ ...options, target, mode, now });
  const post = await connectA1Control(env, fetchImpl);
  const live = () => requireLive(deadline, now);
  const packetSha256 = sha256(text);
  const resetBindingSha256 = catalogSha256(resetSealBindings(packet));
  const call = (operation, body, status = 200) => post(`/v1/reset/${operation}`,
    { approval: text, ...body }, status);
  const fenced = { active: true, fenceActive: true, fenceGeneration: packet.fenceGeneration,
    providerFenceSha256: packet.providerFenceSha256 };
  return { packet, target, deadline, now, live, packetSha256, resetBindingSha256, call, fenced };
}

export async function claimReset(options) {
  const { packet, deadline, now, live, call, packetSha256, resetBindingSha256, fenced, target } = await admit(options, 'executor');
  live();
  const providerAdmissionId = randomUUID();
  // Reservation, both consumption keys, and the provider admission ID are one conditional write.
  let record = await call('reserve', { providerAdmissionId }, 201);
  requireReset(matches({ ...fenced, packetSha256, resetBindingSha256, providerAdmissionId, state: 'RESERVED',
    version: 1, protectedApproved: true }, record));
  const identity = binding(record);
  const key = () => ({ ...identity, version: record.version });
  async function advance(state, evidence = {}) {
    const evidenceSha256 = catalogSha256(evidence);
    const next = await call('transition', { ...key(), from: record.state, state, evidence, evidenceSha256 });
    requireReset(matches({ ...identity, ...fenced, state, evidenceSha256, version: record.version + 1 }, next));
    record = next;
  }
  live();
  await advance('EXECUTOR_ADMISSION_PENDING');
  live();
  async function finish() {
    const receipt = await call('revoke-executor', identity);
    requireReset(matches({ ...identity, ...fenced, executorRevoked: true, executorExited: true },
      receipt) && isDigest(receipt.executorExitSha256));
  }
  const lease = await acquireLease(() => call('executor-lease', key(), 201),
    { ...key(), ...fenced, roleOid: target.executor.oid }, { packet, deadline, now }, finish);
  const leaseLive = () => {
    live();
    requireLive(lease.expiresAt, now);
  };
  let registered = false;
  let preStateRecorded = false;
  const controller = {
    async register(backend) {
      leaseLive();
      requireReset(record.state === 'EXECUTOR_ADMISSION_PENDING' && !registered &&
        Number.isInteger(backend.pid) && backend.pid > 0 &&
        /^[0-9]+\.[0-9]{6}$/u.test(backend.backendStart) && validXid(backend.xid8));
      await advance('EXECUTING', { ...backend, databaseOid: target.databaseOid,
        executorOid: target.executor.oid, primaryLineageSha256: packet.primaryLineageSha256,
        leaseId: lease.leaseId });
      registered = true;
      leaseLive();
    },
    async preState(digest) {
      leaseLive();
      requireReset(registered && !preStateRecorded && digest === packet.preStateSha256);
      await advance('EXECUTING', { preStateSha256: digest });
      preStateRecorded = true;
      leaseLive();
    },
    async committing(postStateSha256) {
      leaseLive();
      requireReset(record.state === 'EXECUTING' && preStateRecorded && isDigest(postStateSha256));
      await advance('COMMITTING', { postStateSha256 });
      leaseLive();
    },
    async outcome(state) {
      requireReset(terminal.includes(state) &&
        (state !== 'COMMITTED_UNVERIFIED_HOLD' || record.state === 'COMMITTING'));
      await advance(state);
    },
  };
  return { packet, lease, controller, target, finish };
}

export async function claimResetReader(options) {
  const { packet, deadline, now, live, call, packetSha256, resetBindingSha256, fenced, target } = await admit(options, 'reader');
  live();
  // This operation retires the original runner by CAS and resolves any racing registration
  // before returning its authoritative XID or positive pre-registration evidence.
  const record = await call('reconcile', { reservationRef: packet.reservationRef });
  const identity = binding(record);
  requireReset(matches({ ...fenced, reservationRef: packet.reservationRef, packetSha256, resetBindingSha256,
    protectedApproved: true, runnerRetired: true, executorExited: true, executorRevoked: true,
    issuanceHistoryComplete: true, primaryLineageSha256: packet.primaryLineageSha256,
    preStateSha256: packet.preStateSha256, head: packet.resetHead }, record) &&
    reconcilable.includes(record.state) && isDigest(record.executorExitSha256) &&
    (record.xid8 === null
      ? ['RESERVED', 'EXECUTOR_ADMISSION_PENDING', 'ROLLED_BACK_UNVERIFIED_HOLD', 'OUTCOME_UNKNOWN'].includes(record.state)
        && record.postStateSha256 === null && ['not-issued', 'revoked-and-exited'].includes(record.issuance)
      : validXid(record.xid8) && record.issuance === 'revoked-and-exited' &&
        (record.postStateSha256 === null || isDigest(record.postStateSha256))));
  let durableOutcome = null;
  if (record.state === 'COMMITTED_UNVERIFIED_HOLD') durableOutcome = 'committed';
  else if (record.state === 'ROLLED_BACK_UNVERIFIED_HOLD') durableOutcome = 'aborted';
  requireReset(durableOutcome !== 'committed' || (validXid(record.xid8) &&
    isDigest(record.postStateSha256)));
  const basis = { xid8: record.xid8, postStateSha256: record.postStateSha256, durableOutcome };
  const version = record.version;
  const reference = { ...identity, version };
  live();
  async function revokeReader(leaseId) {
    // The approved readback and reservation version identify issuance even if its lease ID is invalid.
    const request = leaseId === undefined ? reference : { ...reference, leaseId };
    const exit = await call('revoke-reader', request);
    requireReset(matches({ ...request, ...fenced, readerRevoked: true, readerExited: true }, exit) &&
      resetRef(exit.leaseId) && isDigest(exit.readerExitSha256));
    return exit;
  }
  const lease = await acquireLease(() => call('reader-lease', reference, 201),
    { ...reference, ...fenced, roleOid: target.reader.oid }, { packet, deadline, now }, revokeReader);
  let finished = false;
  const finish = async readback => {
    requireReset(!finished);
    finished = true;
    const exit = await revokeReader(lease.leaseId);
    if (!readback) return { state: 'HOLD' };
    live();
    const rollback = readback.state === 'ROLLED_BACK_VERIFIED_HOLD' &&
      readback.stateSha256 === packet.preStateSha256 && durableOutcome !== 'committed';
    const committed = readback.state === 'COMMITTED_VERIFIED_HOLD' && validXid(record.xid8) &&
      isDigest(record.postStateSha256) && readback.stateSha256 === record.postStateSha256 &&
      durableOutcome !== 'aborted';
    requireReset((rollback || committed) && readback.xid8 === record.xid8 &&
      readback.resolution === (record.xid8 === null ? 'pre-registration' : 'registered-xid'));
    const reset = { ...identity, xid8: record.xid8, postStateSha256: record.postStateSha256,
      primaryLineageSha256: packet.primaryLineageSha256, reader: target.reader.name,
      executorExitSha256: record.executorExitSha256, readerExitSha256: exit.readerExitSha256,
      grantDefinitionSha256: packet.grantDefinitionSha256, markerState: packet.markerState };
    const readbackSha256 = catalogSha256({ ...readback, reset });
    // The authority must recheck the live fence in the same conditional write as publication.
    const result = await call('publish-readback', { ...reference, ...fenced, reset, readback, readbackSha256 });
    requireReset(matches({ ...identity, ...fenced, state: readback.state,
      version: version + 1, resetReadbackSha256: readbackSha256 }, result));
    return { state: readback.state, resetReadbackSha256: readbackSha256 };
  };
  return { packet, target, basis, lease, finish };
}
