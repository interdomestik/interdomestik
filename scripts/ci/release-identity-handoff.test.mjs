import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { collectTree, fileHash } from './release-artifact/artifact.mjs';
import { packArchive, restoreArchive, verifyTransport } from './release-artifact/handoff.mjs';

const evidenceFiles = [
  'inventory.json',
  'configuration.json',
  'provenance.json',
  'producer.json',
  'image-provenance.bundle',
  'image-sbom.bundle',
  'inventory.bundle',
];

function fixture(t) {
  const root = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'release-handoff-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const staging = join(root, '.vercel');
  mkdirSync(join(staging, 'output'), { recursive: true });
  mkdirSync(join(staging, 'evidence'));
  writeFileSync(join(staging, 'output/.hidden'), 'preserve', { mode: 0o755 });
  symlinkSync('.hidden', join(staging, 'output/link'));
  for (const name of evidenceFiles) writeFileSync(join(staging, 'evidence', name), name);
  return { root, staging, archive: join(root, 'release.tar') };
}

test('pack, remove source .vercel and restore into a fresh private tree', t => {
  const { root, staging, archive } = fixture(t);
  const tree = collectTree(staging);
  const sha = packArchive(staging, archive);
  const restored = join(root, 'restored');
  rmSync(staging, { recursive: true });
  restoreArchive(archive, restored, sha);
  assert.deepEqual(collectTree(restored), tree);
  assert.equal(statSync(restored).mode & 0o777, 0o700);
  assert.throws(() => restoreArchive(archive, restored, sha));
  const changed = readFileSync(archive);
  changed[520] ^= 1;
  writeFileSync(archive, changed);
  assert.throws(
    () => restoreArchive(archive, join(root, 'different'), sha),
    /HANDOFF_RESTORE_REFUSED/u
  );
});

test('missing bundles, extra files and output-to-evidence links refuse', t => {
  const { staging, archive } = fixture(t);
  const leaked = join(staging, 'output/leaked');
  symlinkSync('../evidence/inventory.json', leaked);
  assert.throws(() => packArchive(staging, archive));
  rmSync(leaked);
  const extra = join(staging, 'evidence/unexpected');
  writeFileSync(extra, 'extra');
  assert.throws(() => packArchive(staging, archive));
  rmSync(extra);
  rmSync(join(staging, 'evidence/inventory.bundle'));
  assert.throws(() => packArchive(staging, archive));
});

// Captured from Next 16.4.5 collectBuildTraces (standalone, CI=1, VERCEL=1).
// Vercel CLI 65.7.0's standalone file selector retained all 160 paths.
const nextStore =
  'node_modules/.pnpm/next@16.4.5_patch_hash=9471ca2ea404c9240ec4984f31aa1ce80017844a78439e530fd9bdb5f3376914_cecf5872433b6a7cfee5e962b0472e4f/node_modules';
const nextRuntime = `${nextStore}/next`;
const traceGroups = `
>node_modules/.pnpm/@opentelemetry+api@1.9.1/node_modules/@opentelemetry/api
package.json
>node_modules/.pnpm/@opentelemetry+api@1.9.1/node_modules/@opentelemetry/api/build/src
api/context.js api/diag.js api/metrics.js api/propagation.js api/trace.js baggage/context-helpers.js baggage/internal/baggage-impl.js baggage/internal/symbol.js baggage/utils.js
context-api.js context/NoopContextManager.js context/context.js diag-api.js diag/ComponentLogger.js diag/consoleLogger.js diag/internal/logLevelLogger.js diag/types.js index.js
internal/global-utils.js internal/semver.js metrics-api.js metrics/Metric.js metrics/NoopMeter.js metrics/NoopMeterProvider.js propagation-api.js propagation/NoopTextMapPropagator.js
propagation/TextMapPropagator.js trace-api.js trace/NonRecordingSpan.js trace/NoopTracer.js trace/NoopTracerProvider.js trace/ProxyTracer.js trace/ProxyTracerProvider.js
trace/SamplingResult.js trace/context-utils.js trace/internal/tracestate-impl.js trace/internal/tracestate-validators.js trace/internal/utils.js trace/invalid-span-constants.js
trace/span_kind.js trace/spancontext-utils.js trace/status.js trace/trace_flags.js version.js
>node_modules/.pnpm/@swc+helpers@0.5.23/node_modules/@swc/helpers
_/_interop_require_default/package.json cjs/_interop_require_default.cjs esm/_interop_require_default.js package.json
>node_modules/.pnpm/client-only@0.0.1/node_modules/client-only
index.js package.json
>${nextRuntime}
package.json
>${nextRuntime}/dist/compiled
@opentelemetry/api/index.js @opentelemetry/api/package.json bytes/index.js bytes/package.json hash.js/sha256/256.js hash.js/sha256/package.json next-server/server.runtime.prod.js
source-map/package.json source-map/source-map.js stacktrace-parser/package.json stacktrace-parser/stack-trace-parser.cjs.js ws/index.js ws/package.json
>${nextRuntime}/dist/experimental
testmode/context.js testmode/fetch.js testmode/server-edge.js
>${nextRuntime}/dist/lib
client-and-server-references.js constants.js interop-default.js is-error.js picocolors.js
>${nextRuntime}/dist/server
after/builtin-request-context.js app-render/after-task-async-storage-instance.js app-render/after-task-async-storage.external.js app-render/async-local-storage.js
app-render/console-async-storage-instance.js app-render/console-async-storage.external.js app-render/work-async-storage-instance.js app-render/work-async-storage.external.js
app-render/work-unit-async-storage-instance.js app-render/work-unit-async-storage.external.js body-streams.js lib/incremental-cache/memory-cache.external.js
lib/incremental-cache/shared-cache-controls.external.js lib/incremental-cache/tags-manifest.external.js lib/lru-cache.js lib/parse-stack.js lib/route-cache-key.js
lib/router-utils/instrumentation-globals.external.js lib/router-utils/instrumentation-node-extensions.js lib/router-utils/router-server-context.js lib/source-maps.js
lib/trace/constants.js lib/trace/tracer.js load-manifest.external.js node-environment-extensions/console-dim.external.js node-environment-extensions/fast-set-immediate.external.js
node-environment-extensions/unhandled-rejection.external.js normalizers/built/app/app-pathname-normalizer.js normalizers/normalizers.js normalizers/underscore-normalizer.js
normalizers/wrap-normalizer-fn.js patch-error-inspect.js response-cache/types.js route-kind.js route-modules/app-page/module.compiled.js
route-modules/app-page/vendored/contexts/app-router-context.js route-modules/app-page/vendored/contexts/entrypoints.js
route-modules/app-page/vendored/contexts/head-manager-context.js route-modules/app-page/vendored/contexts/hooks-client-context.js
route-modules/app-page/vendored/contexts/image-config-context.js route-modules/app-page/vendored/contexts/router-context.js
route-modules/app-page/vendored/contexts/server-inserted-html.js route-modules/pages/module.compiled.js route-modules/pages/vendored/contexts/app-router-context.js
route-modules/pages/vendored/contexts/entrypoints.js route-modules/pages/vendored/contexts/head-manager-context.js route-modules/pages/vendored/contexts/hooks-client-context.js
route-modules/pages/vendored/contexts/html-context.js route-modules/pages/vendored/contexts/image-config-context.js route-modules/pages/vendored/contexts/loadable-context.js
route-modules/pages/vendored/contexts/loadable.js route-modules/pages/vendored/contexts/router-context.js route-modules/pages/vendored/contexts/server-inserted-html.js
runtime-reacts.external.js web/utils.js
>${nextRuntime}/dist/shared
lib/constants.js lib/deep-freeze.js lib/entry-constants.js lib/error-source.js lib/i18n/normalize-locale-path.js lib/invariant-error.js lib/is-plain-object.js lib/is-thenable.js
lib/modern-browserslist-target.js lib/no-fallback-error.external.js lib/page-path/ensure-leading-slash.js lib/page-path/normalize-page-path.js lib/router/utils/app-paths.js
lib/router/utils/index.js lib/router/utils/interception-routes.js lib/router/utils/is-dynamic.js lib/router/utils/sorted-routes.js lib/segment.js lib/server-reference-info.js
lib/utils.js
>node_modules/.pnpm/react@19.3.0/node_modules/react
cjs/react.production.js index.js package.json
>node_modules/.pnpm/styled-jsx@5.1.6_@babel+core@7.29.7_react@19.3.0/node_modules/styled-jsx
dist/index/index.js index.js package.json style.js
`;
const tracedFiles = traceGroups
  .trim()
  .slice(1)
  .split(/\n>/u)
  .flatMap(group => {
    const [base, ...suffixes] = group.trim().split(/\s+/u);
    return suffixes.map(file => `${base}/${file}`);
  });
const tracedLinks = [
  [
    `${nextStore}/@opentelemetry/api`,
    '../../../@opentelemetry+api@1.9.1/node_modules/@opentelemetry/api',
  ],
  [`${nextStore}/@swc/helpers`, '../../../@swc+helpers@0.5.23/node_modules/@swc/helpers'],
  [
    `${nextStore}/styled-jsx`,
    '../../styled-jsx@5.1.6_@babel+core@7.29.7_react@19.3.0/node_modules/styled-jsx',
  ],
  [
    'node_modules/.pnpm/styled-jsx@5.1.6_@babel+core@7.29.7_react@19.3.0/node_modules/client-only',
    '../../client-only@0.0.1/node_modules/client-only',
  ],
  [
    'node_modules/.pnpm/styled-jsx@5.1.6_@babel+core@7.29.7_react@19.3.0/node_modules/react',
    '../../react@19.3.0/node_modules/react',
  ],
];

test('complete Next 16.4.5 minimal-server trace survives Vercel inventory and deterministic PAX restore', t => {
  const { root, staging, archive } = fixture(t);
  const functionPath = 'output/functions/api/health.func';
  assert.equal(new Set([...tracedFiles, ...tracedLinks.map(([path]) => path)]).size, 160);
  for (const relative of tracedFiles) {
    const path = join(staging, functionPath, relative);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, relative);
  }
  for (const [relative, target] of tracedLinks) {
    const path = join(staging, functionPath, relative);
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path);
  }

  const packagedRuntime = `${functionPath}/${nextRuntime}/dist/server/route-modules/app-page/vendored/contexts/head-manager-context.js`;
  const linkTarget = `../../../${nextRuntime}`;
  const link = join(staging, functionPath, 'apps/web/node_modules/next');
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(linkTarget, link);
  assert.equal(Buffer.byteLength(packagedRuntime.slice('output/'.length)), 260);
  assert.equal(Buffer.byteLength(packagedRuntime), 267);
  assert.equal(
    collectTree(join(staging, 'output')).filter(entry => entry.type === 'file').length,
    tracedFiles.length + 1
  );
  const tree = collectTree(staging);
  const sha = packArchive(staging, archive);
  assert.equal(packArchive(staging, join(root, 'again.tar')), sha);
  const restored = join(root, 'restored');
  restoreArchive(archive, restored, sha);
  assert.deepEqual(collectTree(restored), tree);
  const viaTar = join(root, 'standard-tar');
  mkdirSync(viaTar);
  execFileSync('/usr/bin/tar', ['-xf', archive, '-C', viaTar]);
  const throughLink = `${functionPath}/apps/web/node_modules/next/dist/compiled/next-server/server.runtime.prod.js`;
  for (const directory of [restored, viaTar]) {
    assert.equal(
      readFileSync(join(directory, throughLink), 'utf8'),
      `${nextRuntime}/dist/compiled/next-server/server.runtime.prod.js`
    );
  }

  for (const [key, value] of [
    ['path', packagedRuntime],
    ['linkpath', linkTarget],
  ]) {
    const bytes = readFileSync(archive);
    const offset = bytes.indexOf(`${key}=${value}\n`);
    assert.ok(offset >= 0);
    bytes.write('/', offset + key.length + 1);
    const invalid = join(root, `invalid-${key}.tar`);
    const destination = join(root, `refused-${key}`);
    writeFileSync(invalid, bytes);
    assert.throws(() => restoreArchive(invalid, destination, fileHash(invalid)));
    assert.throws(() => statSync(destination), { code: 'ENOENT' });
  }
});

test('archive validation rejects traversal, device files and oversized entries before restoring', t => {
  const { root, staging, archive } = fixture(t);
  packArchive(staging, archive);
  const valid = readFileSync(archive);
  for (const [offset, length, value] of [
    [0, 100, '../escape/'],
    [156, 1, '3'],
    [124, 12, '77777777777'],
  ]) {
    const invalid = Buffer.from(valid);
    invalid.fill(0, offset, offset + length);
    invalid.write(value, offset);
    invalid.fill(32, 148, 156);
    const sum = invalid.subarray(0, 512).reduce((total, byte) => total + byte, 0);
    invalid.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    const path = join(root, `invalid-${offset}.tar`);
    const destination = join(root, `refused-${offset}`);
    writeFileSync(path, invalid);
    assert.throws(() => restoreArchive(path, destination, fileHash(path)));
    assert.throws(() => statSync(destination), { code: 'ENOENT' });
  }
});

test('transport resolves current successful producer and independent immutable artifact metadata', () => {
  const sha = 'a'.repeat(40);
  const repository = { full_name: 'interdomestik/interdomestik' };
  const receipt = { sha, runId: 42, runAttempt: 1 };
  const env = {
    RELEASE_PRODUCER_RUN_ID: '42',
    RELEASE_PRODUCER_ATTEMPT: '1',
    RELEASE_PRODUCER_SHA: sha,
    RELEASE_PRODUCER_SCOPE_SHA256: 'b'.repeat(64),
    RELEASE_SCOPE_SHA256: 'b'.repeat(64),
    RELEASE_ARTIFACT_ID: '701',
    RELEASE_UPLOAD_DIGEST: 'c'.repeat(64),
  };
  const current = {
    id: 42,
    run_attempt: 1,
    head_sha: sha,
    path: '.github/workflows/cd.yml',
    event: 'workflow_dispatch',
    head_branch: 'main',
    status: 'in_progress',
    repository,
    head_repository: repository,
  };
  const job = {
    run_id: 42,
    run_attempt: 1,
    head_sha: sha,
    name: 'prepare-release',
    status: 'completed',
    conclusion: 'success',
  };
  const artifact = {
    id: 701,
    expired: false,
    name: 'release-preparation-42-1',
    workflow_run: { id: 42, head_sha: sha },
    digest: `sha256:${env.RELEASE_UPLOAD_DIGEST}`,
  };
  const api = (currentRun, producerJob, uploaded) => endpoint => {
    if (endpoint.endsWith('/actions/runs/42')) return currentRun;
    if (endpoint.endsWith('/attempts/1/jobs?per_page=100'))
      return { total_count: 1, jobs: [producerJob] };
    return uploaded;
  };
  assert.equal(verifyTransport(receipt, env, api(current, job, artifact)), 701);
  for (const [context, currentRun, producerJob, uploaded] of [
    [{ ...env, RELEASE_PRODUCER_ATTEMPT: '2' }, current, job, artifact],
    [env, { ...current, run_attempt: 2 }, job, artifact],
    [env, current, { ...job, conclusion: 'failure' }, artifact],
    [env, current, { ...job, run_id: 43 }, artifact],
    [env, current, { ...job, run_attempt: 2 }, artifact],
    [env, current, job, { ...artifact, expired: true }],
    [env, current, job, { ...artifact, id: 702 }],
    [env, current, job, { ...artifact, digest: `sha256:${'d'.repeat(64)}` }],
  ]) {
    assert.throws(() => verifyTransport(receipt, context, api(currentRun, producerJob, uploaded)));
  }
});
