import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// U2-e: runs the collector with only the environment it needs. The staging release-gate step
// carries every release-gate account secret; none of them may reach the collector.

const ALLOWED = Object.freeze([
  'CI',
  'EXPECTED_COMMIT_SHA',
  'GITHUB_RUN_ATTEMPT',
  'GITHUB_RUN_ID',
  'HOME',
  'INTERDOMESTIK_VERCEL_IPV4_ONLY',
  'NODE_OPTIONS',
  'PATH',
  'RUNNER_TEMP',
  'RUNTIME_ATTESTATION_CANONICAL_HOST',
  'RUNTIME_ATTESTATION_HOSTNAME',
  'RUNTIME_ATTESTATION_MODE',
  'RUNTIME_ATTESTATION_OBSERVER_EMAIL',
  'RUNTIME_ATTESTATION_OBSERVER_PASSWORD',
  'RUNTIME_ATTESTATION_RECEIPT_PATH',
  'TMPDIR',
  'VERCEL_AUTOMATION_BYPASS_SECRET',
]);

const A1_ALLOWED = Object.freeze([
  'A1_RUNTIME_ATTESTATION',
  'A1_RUNTIME_APPROVAL',
  'A1_RUNTIME_RECEIPT',
  'GITHUB_ACTIONS',
  'GITHUB_ACTOR',
  'GITHUB_EVENT_NAME',
  'GITHUB_JOB',
  'GITHUB_REF',
  'GITHUB_REPOSITORY',
  'GITHUB_SHA',
  'GITHUB_TRIGGERING_ACTOR',
  'GITHUB_WORKFLOW_REF',
  'GITHUB_WORKFLOW_SHA',
]);

/** The collector's environment: the allowlisted names only, nothing else from the step. */
export function collectorEnv(env) {
  const names = env.A1_RUNTIME_ATTESTATION === '1' ? [...ALLOWED, ...A1_ALLOWED] : ALLOWED;
  return Object.fromEntries(
    names.filter(name => env[name] !== undefined).map(name => [name, env[name]])
  );
}

const HOST = /^[\da-z][\d.a-z-]*\.vercel\.app$/u;
export const SHA = /^[\da-f]{40}$/u;
const DIGEST = /^sha256:[\da-f]{64}$/u;
export const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RESPONSE_BYTES = 256 * 1024;

export class CollectionFailure extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** Only an immutable Vercel deployment host may be contacted. */
export const isAllowedDeploymentHost = value => typeof value === 'string' && HOST.test(value);

export const fail = code => {
  throw new CollectionFailure(code);
};

/** Rejects once `signal` aborts, so a body that stops sending still ends at the deadline. */
function abortion(signal) {
  return new Promise((_resolve, reject) => {
    const stop = () => reject(new Error('aborted'));
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

/** Reads at most MAX_RESPONSE_BYTES of a body before `signal` aborts; otherwise refuses with `code`. */
async function readLimited(response, code, signal) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const stopped = abortion(signal);
  stopped.catch(() => {});
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), stopped]);
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) fail(code);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** A fetch whose every response body is read under one deadline and size cap, then replayed. */
function boundedFetch(fetchImpl, signal, code) {
  return async (url, init = {}) => {
    const response = await Promise.race([fetchImpl(url, { ...init, signal }), abortion(signal)]);
    const text = await readLimited(response, code, signal);
    const empty = [101, 204, 205, 304].includes(response.status);
    return new Response(empty ? null : text, {
      status: response.status,
      headers: response.headers,
    });
  };
}

/** One request whose headers and body share a single deadline; transport failures become `code`. */
export async function request({ fetchImpl, url, init, timeoutMs, code, readBody }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await Promise.race([
      fetchImpl(url, { ...init, signal: controller.signal }),
      abortion(controller.signal),
    ]);
    const body = readBody ? await readLimited(response, code, controller.signal) : null;
    if (!readBody) await response.body?.cancel().catch(() => {});
    return { response, body };
  } catch (error) {
    if (error instanceof CollectionFailure) throw error;
    return fail(code);
  } finally {
    clearTimeout(timer);
  }
}

export async function canonicalEvidence(io, resource, code) {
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

/**
 * The immutable deployment's release identity, bound to the expected commit. The shared helper
 * keeps its host and redirect rules; every response it reads is bounded here by one deadline.
 */
export async function readDeployment({
  hostname,
  expectedSha,
  bypassSecret,
  fetchImpl,
  timeoutMs,
}) {
  // Keep the CLI's top-level await out of the CommonJS callers of request().
  const { fetchVercelAttestation } = await import('../fetch-vercel-attestation.mjs');
  const code = 'DEPLOYMENT_METADATA_UNAVAILABLE';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let metadata;
  try {
    const text = await Promise.race([
      fetchVercelAttestation({
        metadataUrl: `https://${hostname}/.well-known/interdomestik-release-attestation.json`,
        expectedHost: hostname,
        bypassSecret,
        fetchImpl: boundedFetch(fetchImpl, controller.signal, code),
        timeoutMs,
      }),
      abortion(controller.signal),
    ]);
    metadata = JSON.parse(text);
  } catch {
    fail(code);
  } finally {
    clearTimeout(timer);
  }
  const valid =
    metadata?.environment === 'staging' &&
    SHA.test(metadata.commitSha ?? '') &&
    DIGEST.test(metadata.sourceImageDigest ?? '') &&
    DIGEST.test(metadata.vercelOutputDigest ?? '');
  if (!valid) fail('DEPLOYMENT_METADATA_INVALID');
  if (metadata.commitSha !== expectedSha) fail('DEPLOYMENT_COMMIT_MISMATCH');
  return {
    environment: 'staging',
    hostname,
    commitSha: metadata.commitSha,
    sourceImageDigest: metadata.sourceImageDigest,
    vercelOutputDigest: metadata.vercelOutputDigest,
  };
}

function main() {
  const collector = path.join(path.dirname(fileURLToPath(import.meta.url)), 'collect.mjs');
  const result = spawnSync(process.execPath, [collector], {
    env: collectorEnv(process.env),
    stdio: 'inherit',
  });
  process.exitCode = result.status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
