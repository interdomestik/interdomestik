import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ensureLocalTestHosts } from './ensure-local-test-hosts.mjs';
import {
  disposableDatabases,
  projectEnvironment,
  prototypeEnvironment,
} from './parallel-verify-isolation.mjs';
import { joinStages, monitorRss, stageLogger } from './parallel-verify-stages.mjs';
import { installCleanupHandlers } from './run-detached-command.mjs';
import { MANIFEST } from './verification-evidence/manifest.mjs';
import { runCommand } from './verify-machine-probe.mjs';

const tenants = ['ks', 'mk'];
const commands = new Map(MANIFEST.map(([, id, command]) => [id, command]));
const wrapper = 'scripts/run-with-default-db-url.mjs';

function verifyBuild(root, head) {
  const raw = readFileSync(path.join(root, 'apps/web/.next/standalone/.build-stamp.json'), 'utf8');
  const stamp = JSON.parse(raw);
  if (
    stamp.gitSha !== head ||
    stamp.publicEnv?.NEXT_PUBLIC_BILLING_TEST_MODE !== '1' ||
    stamp.buildEnv?.CSP_NONCE_MODE !== 'off' ||
    runCommand('git', ['rev-parse', 'HEAD'], root) !== head
  ) {
    throw new Error('Standalone build does not match this checkout');
  }
  return raw;
}

export function checkReport(file, project) {
  const report = JSON.parse(readFileSync(file, 'utf8'));
  const projects = new Set();
  function collect(suite) {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) projects.add(test.projectName);
    }
    for (const child of suite.suites ?? []) collect(child);
  }
  collect(report);
  if (
    projects.size !== 1 ||
    !projects.has(project) ||
    report.errors?.length ||
    report.stats?.unexpected !== 0 ||
    !report.stats.expected
  ) {
    throw new Error(`Missing or unsuccessful ${project} report`);
  }
}

export async function runSchedule({ full, base, databases, stage, browser, readStamp }) {
  const env = Object.fromEntries(tenants.map(tenant => [tenant, projectEnvironment(base, tenant)]));
  const step = (id, settings) => {
    const [command, ...args] = commands.get(id).split(' ');
    return stage(id, command, args, settings);
  };
  const together = task => joinStages(...tenants.map(tenant => () => task(tenant)));
  const gatekeeper = (name, phase, settings) =>
    stage(name, 'node', [wrapper, 'bash', 'scripts/m4-gatekeeper.sh', phase], {
      ...settings,
      NEXT_PUBLIC_BILLING_TEST_MODE: '1',
    });
  const build = () =>
    gatekeeper('webpack', '--parallel-build', {
      ...env.mk,
      VERIFY_PARALLEL: '1',
      NEXT_BUILD_CPUS: '2',
    });

  // Mirror the outer Mac wrapper before running any check. Fail early on occupied
  // ports and never expose a check to the default shared development database.
  await together(tenant => databases.start(tenant));
  if (full) {
    await together(tenant => stage(`migrate-${tenant}`, 'pnpm', ['db:migrate'], env[tenant]));
    for (const id of ['repo-size', 'contracts', 'release', 'e2e-contracts', 'migration-journal']) {
      await step(id, env.ks);
    }
    // Even an incidental coverage query or build-time read can reach only MK.
    for (const tenant of tenants) databases.check(tenant);
    await joinStages(
      () => step('rls', env.ks),
      async () => {
        for (const id of [
          'production-warnings',
          'i18n',
          'i18n-purity',
          'tenant-guard',
          'architecture',
        ]) {
          await step(id, env.mk);
        }
        await joinStages(
          () =>
            step('coverage', {
              ...env.mk,
              VITEST_MAX_WORKERS: '2',
              npm_config_workspace_concurrency: '1',
            }),
          build
        );
      }
    );
  } else {
    await build();
  }

  console.log('[parallel] checking the shared standalone stamp');
  const stamp = readStamp();
  await together(tenant => {
    databases.check(tenant);
    return gatekeeper(`prepare-${tenant}`, '--parallel-database', env[tenant]);
  });

  // Each setup writes just its own .playwright/state/<tenant>.json and
  // e2e/.auth/<tenant>/. Both must exist before PW_FAST_GATES validates them.
  const pair = phase =>
    together(tenant => {
      databases.check(tenant);
      // The existing login-handoff fixture recognizes the 5432 mapping in CI mode.
      // The Mac runner still enforces one worker, no retries and local reports.
      return browser(phase, tenant, {
        ...env[tenant],
        ...(tenant === 'mk' && { CI: 'true' }),
        NEXT_PUBLIC_BILLING_TEST_MODE: '1',
        PW_FAST_GATES: phase === 'gate' ? '1' : '0',
      });
    });
  await pair('state');
  await pair('gate');
  if (full) {
    databases.check('ks');
    await browser('smoke', 'ks', env.ks);
  }
  if (readStamp() !== stamp) throw new Error('Standalone build changed during verification');
}

export async function verifyParallel({ root, full, play }) {
  console.log('[parallel] checking the local environment, Docker and tenant hosts');
  const base = prototypeEnvironment(root, process.env);
  const head = runCommand('git', ['rev-parse', 'HEAD'], root);
  const stage = stageLogger(root);
  const databases = disposableDatabases(root);
  await ensureLocalTestHosts({ readOnly: true, required: false });
  const browser = (phase, tenant, env) =>
    play(phase, tenant, env, async (command, args, settings, project) => {
      const name = project ?? phase;
      await stage(name, 'node', [wrapper, command, ...args], settings);
      if (project) {
        console.log(
          `[parallel] checking ${project} report ${settings.PLAYWRIGHT_JSON_OUTPUT_FILE}`
        );
        checkReport(settings.PLAYWRIGHT_JSON_OUTPUT_FILE, project);
      }
    });

  // runDetachedCommand forwards cancellation to every active process group.
  // A synchronous exit handler also disposes the owned containers on that path.
  installCleanupHandlers();
  process.on('exit', databases.dispose);
  const stopSampling = monitorRss();
  let success = false;
  try {
    await runSchedule({
      full,
      base,
      databases,
      stage,
      browser,
      readStamp: () => verifyBuild(root, head),
    });
    success = true;
  } finally {
    stopSampling();
    const removed = databases.dispose();
    if (removed) process.off('exit', databases.dispose);
    if (!removed && success) throw new Error('Database cleanup failed');
  }
}
