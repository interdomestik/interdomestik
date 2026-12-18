import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ensureLocalTestHosts } from './ensure-local-test-hosts.mjs';
import {
  disposableDatabases,
  projectDatabaseEnvironment,
  projectEnvironment,
  prototypeEnvironment,
} from './parallel-verify-isolation.mjs';
import { joinStages, monitorRss, stageLogger } from './parallel-verify-stages.mjs';
import { installCleanupHandlers, runDetachedCommand } from './run-detached-command.mjs';
import { MANIFEST } from './verification-evidence/manifest.mjs';
import { childTraceEnabled } from './verify-machine-exec.mjs';
import { runCommand } from './verify-machine-probe.mjs';

const gateProjects = { ks: 'gate-ks-sq', mk: 'gate-mk-mk' };
const tenants = Object.keys(gateProjects);
const commands = new Map(MANIFEST.map(([, id, command]) => [id, command]));
const wrapper = 'scripts/run-with-default-db-url.mjs';

// Choose before starting the shell. Both machine checks must share that shell,
// and a failed trial must never fall through to the serial commands or stamp.
if (import.meta.main) {
  if (process.argv.length !== 2 || childTraceEnabled()) {
    console.error('Verification takes no arguments and requires NODE_DEBUG unset.');
    process.exitCode = 2;
  } else {
    const chain =
      process.env.VERIFY_PARALLEL === '1'
        ? [
            commands.get('begin'),
            'node scripts/run-e2e-lane.mjs verify-parallel',
            commands.get('stamp'),
          ].join(' && ')
        : 'pnpm pr:verify';
    try {
      await runDetachedCommand('/bin/sh', ['-c', chain], {
        cwd: path.resolve(import.meta.dirname, '../..'),
        env: process.env,
      });
    } catch (error) {
      console.error(`Verification stopped (${error.code ?? error.name}).`);
      process.exitCode = error.exitCode ?? 1;
    }
  }
}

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

function reportCounts(file) {
  const report = JSON.parse(readFileSync(file, 'utf8'));
  const counts = new Map();
  function collect(suite) {
    for (const spec of suite.specs ?? []) {
      for (const { projectName } of spec.tests) {
        counts.set(projectName, (counts.get(projectName) ?? 0) + 1);
      }
    }
    for (const child of suite.suites ?? []) collect(child);
  }
  collect(report);
  // Playwright lists unexecuted tests as skipped. Count each test once, never its attempts.
  const { expected, skipped, unexpected, flaky } = report.stats;
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  if (
    !Array.isArray(report.errors) ||
    report.errors.length ||
    unexpected !== 0 ||
    ![expected, skipped, flaky].every(n => Number.isSafeInteger(n) && n >= 0) ||
    expected + skipped + flaky !== total
  ) {
    throw new Error('Invalid or unsuccessful Playwright report');
  }
  return { counts, expected };
}

export function checkDiscovery(file) {
  const { counts } = reportCounts(file);
  if (counts.size !== tenants.length || tenants.some(tenant => !counts.has(gateProjects[tenant]))) {
    throw new Error('Incomplete serial gate discovery');
  }
  return counts;
}

export function checkReport(file, project, discovered) {
  const { counts, expected } = reportCounts(file);
  if (counts.size !== 1 || !counts.has(project) || !expected) {
    throw new Error(`Missing or unsuccessful ${project} report`);
  }
  if (Object.values(gateProjects).includes(project) && counts.get(project) !== discovered) {
    throw new Error(`Wrong test count for ${project}`);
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
    // Serial checks precede the browser setup and use the default host settings.
    const checkEnv = Object.fromEntries(
      tenants.map(tenant => [tenant, projectDatabaseEnvironment(base, tenant)])
    );
    await together(tenant => stage(`migrate-${tenant}`, 'pnpm', ['db:migrate'], checkEnv[tenant]));
    for (const id of ['repo-size', 'contracts', 'release', 'e2e-contracts', 'migration-journal']) {
      await step(id, checkEnv.ks);
    }
    // Even an incidental coverage query or build-time read can reach only MK.
    for (const tenant of tenants) databases.check(tenant);
    await joinStages(
      () => step('rls', checkEnv.ks),
      async () => {
        for (const id of [
          'production-warnings',
          'i18n',
          'i18n-purity',
          'tenant-guard',
          'architecture',
        ]) {
          await step(id, checkEnv.mk);
        }
        await joinStages(
          () =>
            step('coverage', {
              ...checkEnv.mk,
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

  // Browser children inherit this run's signing key. Never pass it in argv or
  // Playwright's webServer.env, which is serialized into the JSON report.
  const secret = randomBytes(32).toString('base64url');
  const pair = (phase, discovery) =>
    together(tenant => {
      databases.check(tenant);
      const settings = {
        ...env[tenant],
        BETTER_AUTH_SECRET: secret,
        VERIFY_PARALLEL: '1',
        NEXT_PUBLIC_BILLING_TEST_MODE: '1',
        PW_FAST_GATES: phase === 'gate' ? '1' : '0',
      };
      return browser(phase, tenant, settings, discovery?.get(gateProjects[tenant]));
    });
  // Both state files must exist before discovery loads the fast gate config.
  await pair('state');
  databases.check('ks');
  const discovery = await browser('discover', 'ks', {
    ...env.ks,
    NEXT_PUBLIC_BILLING_TEST_MODE: '1',
    PW_FAST_GATES: '1',
  });
  await pair('gate', discovery);
  if (full) {
    databases.check('ks');
    await browser('smoke', 'ks', { ...env.ks, BETTER_AUTH_SECRET: secret });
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
  const browser = async (phase, tenant, env, discovered) => {
    const name = { gate: gateProjects[tenant], state: `setup-${tenant}` }[phase] ?? phase;
    const file = await play(phase, tenant, env, async (command, args, settings) => {
      await stage(name, 'node', [wrapper, command, ...args], settings);
      return settings.PLAYWRIGHT_JSON_OUTPUT_FILE;
    });
    if (phase === 'discover') {
      const counts = checkDiscovery(file);
      for (const [project, count] of counts)
        console.log(`[parallel] discovered ${project}=${count}`);
      return counts;
    }
    if (phase !== 'smoke') {
      console.log(`[parallel] checking ${name} report ${file}`);
      checkReport(file, name, discovered);
    }
  };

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
