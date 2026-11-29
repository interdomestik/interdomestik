import { config as loadEnv } from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { E2E_TENANT_STATE_FIXTURES } from './e2e-tenant-state-fixtures';
import { PILOT_SWITCH_CATEGORY, PILOT_SWITCH_KEYS } from './pilot-switch';
import {
  assertDisposableTarget,
  assertSeedModeAllowed,
  assertSeedTargetAllowed,
  importSeedDatabase,
  exitSeed,
} from './seed-target-guard';
import { getGitSha, SeedRunFailure } from './seed-first-build';
import {
  decideFirstBuild,
  parseMode,
  refuseHostedRlsIntegration,
  reportLegacyResetDecision,
  reportSeedFailure,
  type LegacyResetDecision,
  type SeedCliDependencies,
} from './seed-first-build/cli';
import type { SeedTargetClassification } from './seed-target-classification';
import { seedFull } from './seed-full';
import { seedGolden } from './seed-golden';
import {
  cleanSeededLegalAcceptance,
  runGoldenFirstBuild,
  seedLegalAcceptance,
} from './seed-golden/index';
import { runSeedMode } from './seed-mode';
import { TENANTS } from './seed-golden/constants';
import { seedAgentPack } from './seed-packs/agent-pack';
import { seedKsWorkflowPack } from './seed-packs/ks-workflow-pack';
import { buildReceipt, logReceipt, type SeedReceipt } from './seed-receipt';
import { createSeedConfig, type SeedMode } from './seed-types';
import { SEED_VERSION } from './seed-version';
import { seedWorkload } from './seed-workload';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isMain = process.argv[1] === __filename;
let cliTarget: SeedTargetClassification | undefined;
type SeedDatabase = Awaited<ReturnType<typeof importSeedDatabase>>['db'];

export { getGitSha };
export type { SeedCliDependencies } from './seed-first-build/cli';

function loadEnvFromRoot() {
  if (!isMain) return;
  const rootDir = path.resolve(__dirname, '../../..');
  const envFiles = ['.env', '.env.local'];

  for (const file of envFiles) {
    const filePath = path.join(rootDir, file);
    if (fs.existsSync(filePath)) {
      loadEnv({ path: filePath, quiet: true });
    }
  }
}

loadEnvFromRoot();

/** Deterministic base time for seeding (ensures reproducible timestamps). */
const E2E_SEED_BASE_TIME = new Date('2026-01-01T00:00:00Z');

/**
 * Check existing seed meta and determine if reset is needed
 */
async function checkSeedMeta(
  db: SeedDatabase,
  mode: SeedMode,
  forceReset: boolean
): Promise<LegacyResetDecision> {
  const existingMeta = await readSeedMeta(db);
  if (existingMeta) {
    if (mode === 'e2e') {
      if (existingMeta.version !== SEED_VERSION) {
        return {
          action: 'seed',
          reason: `Version mismatch: ${existingMeta.version} -> ${SEED_VERSION}`,
        };
      }
      return { action: 'seed', reason: 'E2E mode always reseeds' };
    }

    if (!forceReset) {
      return {
        action: 'skip',
        reason: `Data exists (v${existingMeta.version}). Use --reset to overwrite.`,
      };
    }

    return { action: 'seed', reason: '--reset flag provided' };
  }

  const hasData = await hasExistingData(db);
  if (hasData) {
    if (mode === 'e2e') {
      return {
        action: 'seed',
        reason: 'seed_meta missing but data exists; E2E reset permitted.',
      };
    }

    if (!forceReset) {
      return {
        action: 'block',
        reason: 'seed_meta missing but data exists. Use --reset to overwrite.',
      };
    }

    return {
      action: 'seed',
      reason: 'seed_meta missing but data exists; --reset flag provided.',
    };
  }

  return { action: 'seed', reason: 'Fresh seed (seed_meta missing, no data found).' };
}

async function readSeedMeta(db: SeedDatabase) {
  try {
    return await db.query.seedMeta.findFirst();
  } catch {
    return null;
  }
}

async function hasExistingData(db: SeedDatabase): Promise<boolean> {
  try {
    const user = await db.query.user.findFirst({ columns: { id: true } });
    if (user) return true;
    const tenant = await db.query.tenants.findFirst({ columns: { id: true } });
    return Boolean(tenant);
  } catch {
    return false;
  }
}

async function writeSeedMeta(
  db: SeedDatabase,
  { seedMeta }: typeof import('./schema'),
  receipt: SeedReceipt
): Promise<void> {
  await db
    .insert(seedMeta)
    .values({ id: 1, ...receipt })
    .onConflictDoUpdate({ target: seedMeta.id, set: receipt });
}

/**
 * Unified Seeding Runner
 *
 * Usage: tsx src/seed.ts [mode] [--reset]
 * Modes:
 *   - e2e:      Baseline (Golden) + KS Workflow Pack (Strict, deterministic)
 *   - golden:   Baseline (Golden) (Demo/QA)
 *   - full:     Baseline + Full Pack (Workload/Stress)
 *   - workload: Baseline + Workload overlay
 *
 * Flags:
 *   --reset: Force reset for golden/full/workload modes
 */
function resolveSeedBaseTime(mode: SeedMode): Date {
  return mode === 'e2e' ? new Date(E2E_SEED_BASE_TIME) : new Date();
}

async function seedOpenPilotSwitches(
  db: SeedDatabase,
  { tenantSettings }: typeof import('./schema')
) {
  const tenantIds = [
    ...Object.values(TENANTS),
    ...Object.values(E2E_TENANT_STATE_FIXTURES).map(tenant => tenant.id),
  ];
  const value = { enabled: true, revision: 1 };
  await db
    .insert(tenantSettings)
    .values(
      tenantIds.flatMap(tenantId =>
        PILOT_SWITCH_KEYS.map(key => ({
          id: `e2e_pilot_${tenantId}_${key}`,
          tenantId,
          category: PILOT_SWITCH_CATEGORY,
          key,
          value,
        }))
      )
    )
    .onConflictDoUpdate({
      target: [tenantSettings.tenantId, tenantSettings.category, tenantSettings.key],
      set: { value },
    });
}

async function main() {
  const targetClassification = assertSeedTargetAllowed(process.env);
  cliTarget = targetClassification;
  await runSeedCli(process.argv.slice(2), process.env, {
    assertSeedTargetAllowed: () => targetClassification,
    runGoldenFirstBuild,
    exitSeed,
    console,
  });
}

async function seedCliStatus(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  deps: SeedCliDependencies
): Promise<number> {
  const { console: output } = deps;
  const targetClassification =
    deps.runGoldenFirstBuild === runGoldenFirstBuild
      ? assertSeedTargetAllowed(process.env)
      : deps.assertSeedTargetAllowed(env);
  const hosted = targetClassification === 'confirmed-non-local';
  const mode = parseMode(argv, output);
  const forceReset = argv.includes('--reset');
  if (!mode) return 1;
  assertSeedModeAllowed(mode, targetClassification);
  if (mode === 'e2e') assertDisposableTarget(env);
  if (refuseHostedRlsIntegration(env, hosted, output)) return 1;

  const seedBaseTime = resolveSeedBaseTime(mode);
  const config = createSeedConfig(mode, seedBaseTime);
  if (mode === 'golden' && !forceReset) {
    return decideFirstBuild(config, env, targetClassification, deps, output);
  }
  if (assertSeedTargetAllowed(process.env) !== targetClassification) {
    throw new SeedRunFailure('classify');
  }
  if (refuseHostedRlsIntegration(process.env, hosted, output)) return 1;
  if (mode === 'e2e') assertDisposableTarget(process.env);
  const receipt = buildReceipt(mode, seedBaseTime, getGitSha());
  if (!hosted) logReceipt(receipt);
  const { db } = await importSeedDatabase();
  const schema = await import('./schema');

  // Hosted golden with --reset always seeds. A legacy read cannot change that decision.
  const resetDecision = hosted
    ? ({ action: 'seed', reason: 'seed' } as const)
    : await checkSeedMeta(db, mode, forceReset);
  const resetStatus = reportLegacyResetDecision(resetDecision, output);
  if (resetStatus !== undefined) return resetStatus;

  output.log(`🌱 Unified Seeder: Running mode '${mode}'...
`);
  try {
    await runSeedMode(
      config,
      {
        seedAgentPack,
        seedFull,
        seedGolden,
        seedKsWorkflowPack,
        seedOpenPilotSwitches: () => seedOpenPilotSwitches(db, schema),
        seedWorkload,
      },
      hosted ? undefined : { clean: cleanSeededLegalAcceptance, seed: seedLegalAcceptance }
    );
  } catch (error) {
    throw new SeedRunFailure('seed', error);
  }

  try {
    await writeSeedMeta(db, schema, receipt);
  } catch (error) {
    throw new SeedRunFailure('receipt', error);
  }
  output.log(`
✅ Seed Complete [${mode}]`);
  return 0;
}

export async function runSeedCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  deps: SeedCliDependencies
) {
  let status: number;
  try {
    status = await seedCliStatus(argv, env, deps);
  } catch (error) {
    reportSeedFailure(error, deps.console);
    status = 1;
  }
  await deps.exitSeed(status);
}

if (isMain) {
  main().catch(() => {
    console.error('SEED_FAILED stage=run');
    if (cliTarget === 'confirmed-non-local') process.exit(1);
    return exitSeed(1);
  });
}
