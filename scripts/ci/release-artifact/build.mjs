import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { COMMIT, HEX, ID, matches } from '../migration-phase/proof.mjs';
import { assertBuildEnvironment, configuration, ORIGINS, profileFromEnv } from './config.mjs';
import { assertApproval, preparationReceipt, REPOSITORY } from './dispatch.mjs';
import { artifactPath, runnerPath } from './paths.mjs';
import { encode } from '../release-identity/entry.mjs';
import { codeOf } from '../release-identity/errors.mjs';
import { check, exact } from '../release-identity/schema.mjs';
import { parseBytes } from '../release-identity/strict-json.mjs';

export const STAMP_PREFIX = 'INTERDOMESTIK_RELEASE_STAMP_V1:';
export const STAMP_PLACEHOLDER = "const compiled: string | null = JSON.parse('null');";
const STAMP_PATH = 'apps/web/src/features/health/release-stamp.ts';
const SETTINGS = '.release-preparation.json';
const REFUSED = 'BUILD_IDENTITY_REFUSED';

export function makeBuildId(receipt, entropy = randomBytes(16)) {
  const id = `${receipt.environment}-${receipt.runId}-${receipt.runAttempt}-${entropy.toString('hex')}`;
  check(entropy.length === 16 && matches(ID, id), REFUSED);
  return id;
}

export function producerIdentity(receipt, buildId) {
  const prefix = `${receipt.environment}-${receipt.runId}-${receipt.runAttempt}-`;
  check(
    matches(ID, buildId) &&
      buildId.startsWith(prefix) &&
      /^[a-f0-9]{32}$/u.test(buildId.slice(prefix.length)),
    REFUSED
  );
  return {
    repository: REPOSITORY,
    workflowSha: receipt.workflowSha,
    runId: receipt.runId,
    runAttempt: receipt.runAttempt,
    buildId,
  };
}

export function releaseStamp(receipt, configSha256, buildId) {
  producerIdentity(receipt, buildId);
  return validateStamp({
    version: 1,
    environment: receipt.environment,
    origin: ORIGINS[receipt.environment],
    commitSha: receipt.sha,
    buildId,
    configSha256,
  });
}

export function validateStamp(stamp) {
  exact(
    stamp,
    ['version', 'environment', 'origin', 'commitSha', 'buildId', 'configSha256'],
    REFUSED
  );
  check(
    stamp.version === 1 &&
      Object.hasOwn(ORIGINS, stamp.environment) &&
      stamp.origin === ORIGINS[stamp.environment] &&
      matches(COMMIT, stamp.commitSha) &&
      matches(ID, stamp.buildId) &&
      matches(HEX, stamp.configSha256),
    REFUSED
  );
  return stamp;
}

export function initializeBuild(env, docker, vercel) {
  const receipt = preparationReceipt(env);
  assertApproval(receipt, env);
  const profile = profileFromEnv(env);
  const stamp = releaseStamp(receipt, env.RELEASE_CONFIG_SHA256, makeBuildId(receipt));
  const bytes = encode({ profile, stamp });
  for (const root of [docker, vercel]) {
    const settings = artifactPath(runnerPath(root, REFUSED), SETTINGS, REFUSED);
    writeFileSync(settings, bytes, { mode: 0o600, flag: 'wx' });
  }
  return { profile, stamp };
}

export function finishBuildStamp(root, env) {
  const builder = env.RELEASE_PREPARATION_BUILD;
  const settings = artifactPath(root, SETTINGS, REFUSED);
  const { profile, stamp } = parseBytes(readFileSync(settings), 'BUILD_SETTINGS');
  validateStamp(stamp);
  configuration(encode(profile), stamp.configSha256, stamp.environment);
  const measured = assertBuildEnvironment(profile, builder, env);
  const path = artifactPath(root, STAMP_PATH, REFUSED);
  const parts = readFileSync(path, 'utf8').split(STAMP_PLACEHOLDER);
  check(parts.length === 2, REFUSED);
  // These bytes are identical only when both preflights consumed the same approved settings.
  // The compiled health implementation consumes the complete value.
  const evidence = encode({ stamp, measured }).toString('base64url');
  writeFileSync(path, parts.join(`const compiled: string | null = "${STAMP_PREFIX}${evidence}";`));
  return measured;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { profile, stamp } = initializeBuild(process.env, process.argv[2], process.argv[3]);
    process.stdout.write(
      `build_id=${stamp.buildId}\norigin=${stamp.origin}\ntarget=${profile.target}\nteam=${profile.teamId}\nproject=${profile.projectId}\ncsp_mode=${profile.docker.cspMode}\n`
    );
  } catch (error) {
    console.error(codeOf(error));
    process.exitCode = 1;
  }
}
