import { EnrolError, sha256 } from './enrol-core.mjs';
import { request } from './isolated-collect.mjs';

const REF = /^[A-Za-z0-9_-]{1,128}$/u;
const UINT64 = /^[1-9]\d{0,19}$/u;
const READER = /^[a-z0-9][a-z0-9_-]{0,62}$/iu;
const GITHUB_TOKEN_HOST = /^(?:token|pipelines[a-z0-9-]+)\.actions\.githubusercontent\.com$/u;
const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u;
const HANDOFF = 'A1_RESET_HANDOFF_REFUSED';
const UNAVAILABLE = 'A1_CONTROL_UNAVAILABLE';
const CLAIM = 'A1_RECOVERY_CLAIM_REFUSED';

export const isDigest = value => typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);
const isRef = value => typeof value === 'string' && REF.test(value);
const isUint64 = value =>
  typeof value === 'string' && UINT64.test(value) && BigInt(value) <= 18446744073709551615n;

export function requireA1(condition, code) {
  if (!condition) throw new EnrolError(code);
}

export function resetBindings(value, code) {
  const {
    reservationRef,
    xid8,
    postStateSha256,
    fenceGeneration,
    primaryLineageSha256,
    reader,
    executorExitSha256,
    readerExitSha256,
    grantDefinitionSha256,
    markerState,
  } = value ?? {};
  requireA1(
    isRef(reservationRef) &&
      isUint64(xid8) &&
      BigInt(xid8) >= 3n &&
      isUint64(fenceGeneration) &&
      typeof reader === 'string' &&
      READER.test(reader) &&
      [
        postStateSha256,
        primaryLineageSha256,
        executorExitSha256,
        readerExitSha256,
        grantDefinitionSha256,
      ].every(isDigest) &&
      ['absent', 'preserved'].includes(markerState),
    code
  );
  return {
    reservationRef,
    xid8,
    postStateSha256,
    fenceGeneration,
    primaryLineageSha256,
    reader,
    executorExitSha256,
    readerExitSha256,
    grantDefinitionSha256,
    markerState,
  };
}

export function matchesBindings(expected, candidate) {
  return Object.entries(expected).every(([field, value]) => candidate?.[field] === value);
}

function httpsUrl(value, code) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new EnrolError(code);
  }
  requireA1(
    url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash,
    code
  );
  return url;
}

async function requestJson(fetchImpl, url, { status, code, ...init }) {
  try {
    const { response, body } = await request({
      fetchImpl,
      url,
      init: { ...init, cache: 'no-store', redirect: 'error' },
      timeoutMs: 10000,
      code: UNAVAILABLE,
      readBody: true,
    });
    if (response.status === 409 && code === CLAIM) throw new EnrolError(CLAIM);
    requireA1(response.status === status && Buffer.byteLength(body) <= 24000, UNAVAILABLE);
    const record = JSON.parse(body);
    requireA1(record && typeof record === 'object' && !Array.isArray(record), UNAVAILABLE);
    return record;
  } catch (error) {
    if (error instanceof EnrolError && error.code === CLAIM) throw error;
    throw new EnrolError(UNAVAILABLE);
  }
}

export async function connectA1Control(env, fetchImpl) {
  const origin = httpsUrl(env.A1_CONTROL_ORIGIN, UNAVAILABLE).origin;
  requireA1(env.A1_CONTROL_ORIGIN === origin, UNAVAILABLE);
  const oidc = httpsUrl(env.ACTIONS_ID_TOKEN_REQUEST_URL, UNAVAILABLE);
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  requireA1(GITHUB_TOKEN_HOST.test(oidc.hostname) && requestToken, UNAVAILABLE);
  oidc.searchParams.set('audience', origin);
  const { value } = await requestJson(fetchImpl, oidc, {
    status: 200,
    headers: { authorization: `Bearer ${requestToken}` },
  });
  requireA1(typeof value === 'string' && JWT.test(value), UNAVAILABLE);

  return (pathname, body, status, code) => {
    const url = new URL(origin);
    url.pathname = pathname;
    return requestJson(fetchImpl, url, {
      status,
      code,
      method: 'POST',
      headers: { authorization: `Bearer ${value}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  };
}

export async function claimRecovery({ env, approval, reset, target, fetchImpl, now }) {
  requireA1(isRef(approval.approvalId), 'A1_APPROVAL_REFUSED');
  const deadline = Date.parse(approval.expiresAt);
  const requireLiveApproval = () => requireA1(now() < deadline, 'A1_APPROVAL_EXPIRED');
  requireLiveApproval();
  const post = await connectA1Control(env, fetchImpl);
  const approvalText = env.A1_RUNTIME_APPROVAL;
  requireLiveApproval();
  const outcome = await post('/v1/recovery/outcome', { approval: approvalText }, 200);
  const { outcomeVersion } = outcome;
  requireA1(
    isUint64(outcomeVersion) &&
      matchesBindings(
        {
          state: 'COMMITTED_VERIFIED_HOLD',
          active: true,
          fenceActive: true,
          executorExited: true,
          readerExited: true,
          projectRef: target.projectRef,
          databaseOid: target.databaseOid,
          systemIdentifier: target.systemIdentifier,
          head: approval.head,
          authoritySha256: approval.authoritySha256,
          journalSha256: approval.journalSha256,
          ledgerSha256: approval.ledgerSha256,
          resetReadbackSha256: approval.resetReadbackSha256,
          providerFenceSha256: approval.providerFenceSha256,
        },
        outcome
      ) &&
      matchesBindings(reset, outcome.reset),
    HANDOFF
  );

  // The authority rechecks the live fence and outcome while consuming the approval and run.
  requireLiveApproval();
  const lease = await post(
    '/v1/recovery/claim',
    { approval: approvalText, outcomeVersion },
    201,
    CLAIM
  );
  const expiresAt = Date.parse(lease.expiresAt);
  requireA1(
    matchesBindings(
      {
        approvalSha256: sha256(approvalText),
        reservationRef: reset.reservationRef,
        fenceGeneration: reset.fenceGeneration,
        outcomeVersion,
      },
      lease
    ) &&
      typeof lease.provisionerUrl === 'string' &&
      now() < expiresAt &&
      expiresAt <= deadline,
    CLAIM
  );
  return { provisionerUrl: lease.provisionerUrl, expiresAt };
}
