import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  CollectionFailure,
  fail,
  isAllowedDeploymentHost,
  readDeployment,
  request,
  REQUEST_TIMEOUT_MS,
  SHA,
} from './isolated-collect.mjs';
import { DOOR, MARKER, PG_VERSION, attestationAdmission } from './a1-staging-authority.mjs';
import { EnrolError } from './enrol-core.mjs';
import { checkedOutSha } from './enrol-staging.mjs';
import { evaluateObservation } from './evaluate.mjs';
import { readExpectedLedger } from './journal.mjs';
import { buildA1Receipt, buildReceipt, receiptPathFor } from './receipt.mjs';
import { STAGING_EXPECTATION } from './staging-expectation.mjs';

const KNOWN_REFUSALS = new Set([
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'INVALID_CHALLENGE',
  'BODY_TOO_LARGE',
  'OBSERVATION_FAILED',
  'OBSERVATION_TIMEOUT',
]);

function cookieHeader(response) {
  const cookies = (response.headers.getSetCookie?.() ?? [])
    .map(entry => entry.split(';')[0].trim())
    .filter(pair => /^[\w.-]+=[^;\s]*$/u.test(pair));
  return cookies.length > 0 ? cookies.join('; ') : null;
}

async function signIn({ origin, canonicalOrigin, credentials, headers, fetchImpl, timeoutMs }) {
  const { response } = await request({
    fetchImpl,
    timeoutMs,
    code: 'SIGN_IN_TRANSPORT',
    readBody: false,
    url: `${origin}/api/auth/sign-in/email`,
    init: {
      method: 'POST',
      redirect: 'manual',
      headers: {
        ...headers,
        'content-type': 'application/json',
        Origin: canonicalOrigin,
        Referer: `${canonicalOrigin}/en/login`,
      },
      body: JSON.stringify({ email: credentials.email, password: credentials.password }),
    },
  });
  const cookie = response.status === 200 ? cookieHeader(response) : null;
  return cookie ?? fail('SIGN_IN_FAILED');
}

async function observe({ origin, cookie, challenge, headers, fetchImpl, timeoutMs }) {
  const { response, body: raw } = await request({
    fetchImpl,
    timeoutMs,
    code: 'OBSERVATION_TRANSPORT',
    readBody: true,
    url: `${origin}/api/health`,
    init: {
      method: 'POST',
      redirect: 'manual',
      headers: { ...headers, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ challenge }),
    },
  });
  let body = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  if (response.status === 200) return body;
  const refusal = typeof body?.error === 'string' ? body.error : '';
  return fail(KNOWN_REFUSALS.has(refusal) ? `OBSERVATION_${refusal}` : 'OBSERVATION_REFUSED');
}

async function canonicalEvidence(io, resource, code) {
  const { response, body } = await request({
    ...io,
    url: `${io.origin}${resource}`,
    code,
    readBody: true,
    init: {
      method: 'GET',
      redirect: 'manual',
      headers: { ...io.headers, 'cache-control': 'no-cache' },
    },
  });
  if (response.status !== 200) fail(code);
  try {
    return JSON.parse(body);
  } catch {
    return fail(code);
  }
}

async function verifyCanonical(io, deployment) {
  const code = 'A1_CANONICAL_DEPLOYMENT_MISMATCH';
  const metadata = await canonicalEvidence(
    io,
    '/.well-known/interdomestik-release-attestation.json',
    code
  );
  if (
    metadata?.environment !== 'staging' ||
    ['commitSha', 'sourceImageDigest', 'vercelOutputDigest'].some(
      field => metadata[field] !== deployment[field]
    )
  )
    fail(code);
}

export async function collectA1({
  env,
  head,
  root,
  fetchImpl = fetch,
  now = Date.now,
  randomBytesImpl = randomBytes,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  let handoff;
  let deployment;
  let challenge;
  let observation;
  let codes = [];
  try {
    const journal = readExpectedLedger(root);
    handoff = attestationAdmission(env, head, journal, now());
    const approved = handoff.deployment;
    deployment = await readDeployment({
      hostname: approved.hostname,
      expectedSha: head,
      bypassSecret: env.VERCEL_AUTOMATION_BYPASS_SECRET ?? '',
      fetchImpl,
      timeoutMs,
    });
    if (
      deployment.sourceImageDigest !== approved.sourceImageDigest ||
      deployment.vercelOutputDigest !== approved.vercelOutputDigest
    )
      fail('A1_DEPLOYMENT_DIGEST_MISMATCH');
    const origin = `https://${DOOR}`;
    const secret = env.VERCEL_AUTOMATION_BYPASS_SECRET;
    const io = {
      origin,
      headers: secret ? { 'x-vercel-protection-bypass': secret } : {},
      fetchImpl,
      timeoutMs,
    };
    await verifyCanonical(io, deployment);
    const credentials = {
      email: env.RUNTIME_ATTESTATION_OBSERVER_EMAIL,
      password: env.RUNTIME_ATTESTATION_OBSERVER_PASSWORD,
    };
    if (!credentials.email || !credentials.password) fail('OBSERVER_ACCOUNT_UNPROVISIONED');
    const cookie = await signIn({ ...io, canonicalOrigin: origin, credentials });
    challenge = randomBytesImpl(32).toString('base64url');
    const start = now();
    observation = await observe({ ...io, cookie, challenge });
    codes = evaluateObservation(observation, {
      expectation: { ...STAGING_EXPECTATION, backendMarker: MARKER },
      journal: journal.entries,
      request: { challenge, commitSha: head },
    }).failureCodes;
    const observedAt = Date.parse(observation?.observedAt);
    if (!(start - 30_000 <= observedAt && observedAt <= now() + 30_000))
      codes.push('A1_OBSERVATION_STALE');
    if (observation?.serverVersionNum !== PG_VERSION) codes.push('A1_SERVER_VERSION_MISMATCH');
    const health = await canonicalEvidence(io, '/api/health', 'A1_DATABASE_UNHEALTHY');
    if (
      health?.status !== 'healthy' ||
      health.services?.database?.status !== 'healthy' ||
      health.build?.commitSha !== head ||
      health.build?.deployEnv !== 'staging'
    )
      fail('A1_DATABASE_UNHEALTHY');
    await verifyCanonical(io, deployment);
  } catch (error) {
    codes.push(
      error instanceof EnrolError || error instanceof CollectionFailure
        ? error.code
        : 'A1_COLLECTOR_ERROR'
    );
  }
  return buildA1Receipt({ codes, deployment, handoff, challenge, observation });
}

/** Runs one collection. Every input is explicit so tests can drive it without a network. */
export async function collect(input) {
  const {
    root,
    mode,
    hostname,
    canonicalHost,
    expectedSha,
    credentials,
    fetchImpl = fetch,
    requestTimeoutMs: timeoutMs = REQUEST_TIMEOUT_MS,
  } = input;
  const expectation = input.expectation ?? STAGING_EXPECTATION;
  const { journalSha256, entries } = readExpectedLedger(root);
  const challenge = (input.randomBytesImpl ?? randomBytes)(32).toString('base64url');
  const context = {
    expectationSha256: createHash('sha256').update(JSON.stringify(expectation)).digest('hex'),
    journalSha256,
    expectedLedgerCount: entries.length,
    challenge,
    collectedAt: (input.now ?? (() => new Date()))().toISOString(),
    runId: input.runId ?? null,
    runAttempt: input.runAttempt ?? null,
    deployment: null,
  };
  const receipt = (failureCodes, observation = null) =>
    buildReceipt({ mode, failureCodes, context, observation });

  if (!isAllowedDeploymentHost(hostname)) return receipt(['COLLECTOR_INPUT_INVALID']);
  if (!SHA.test(expectedSha ?? '')) return receipt(['COLLECTOR_INPUT_INVALID']);
  if (!credentials?.email || !credentials?.password)
    return receipt(['OBSERVER_ACCOUNT_UNPROVISIONED']);
  const headers = input.bypassSecret ? { 'x-vercel-protection-bypass': input.bypassSecret } : {};
  const origin = `https://${hostname}`;
  try {
    context.deployment = await readDeployment({
      hostname,
      expectedSha,
      bypassSecret: input.bypassSecret,
      fetchImpl,
      timeoutMs,
    });
    const canonicalOrigin = `https://${canonicalHost}`;
    const io = { origin, headers, fetchImpl, timeoutMs };
    const cookie = await signIn({ ...io, canonicalOrigin, credentials });
    const observation = await observe({ ...io, cookie, challenge });
    const { failureCodes } = evaluateObservation(observation, {
      expectation,
      journal: entries,
      request: { challenge, commitSha: expectedSha },
    });
    return receipt(failureCodes, observation);
  } catch (error) {
    if (error instanceof CollectionFailure) return receipt([error.code]);
    return receipt(['COLLECTOR_ERROR']);
  }
}

/** `enforce`: only PASS exits 0. `observe`: a written receipt exits 0 whatever its status. */
export function exitCodeFor(receipt) {
  return receipt.mode === 'observe' || receipt.status === 'PASS' ? 0 : 1;
}

async function main() {
  const env = process.env;
  if (env.A1_RUNTIME_ATTESTATION === '1') {
    const root = process.cwd();
    const receipt = await collectA1({ env, head: checkedOutSha(root), root });
    const dir = path.join(root, 'tmp', 'a1-runtime-attestation');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
    console.log(`A1 runtime attestation: ${receipt.status} ${receipt.failureCodes.join(',')}`);
    process.exitCode = exitCodeFor(receipt);
    return;
  }
  const receipt = await collect({
    root: process.cwd(),
    mode: env.RUNTIME_ATTESTATION_MODE,
    hostname: env.RUNTIME_ATTESTATION_HOSTNAME,
    canonicalHost: env.RUNTIME_ATTESTATION_CANONICAL_HOST,
    expectedSha: env.EXPECTED_COMMIT_SHA,
    bypassSecret: env.VERCEL_AUTOMATION_BYPASS_SECRET,
    credentials: {
      email: env.RUNTIME_ATTESTATION_OBSERVER_EMAIL,
      password: env.RUNTIME_ATTESTATION_OBSERVER_PASSWORD,
    },
    runId: env.GITHUB_RUN_ID,
    runAttempt: env.GITHUB_RUN_ATTEMPT,
  });
  const out = receiptPathFor(
    process.cwd(),
    env.GITHUB_RUN_ID,
    env.RUNTIME_ATTESTATION_RECEIPT_PATH
  );
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(receipt, null, 2)}\n`);
  const summary = `U2-e runtime attestation (${receipt.mode}): ${receipt.status} ${receipt.failureCodes.join(',')}`;
  console.log(receipt.status === 'PASS' ? summary : `::warning::${summary}`);
  process.exitCode = exitCodeFor(receipt);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
