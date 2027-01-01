import type { SeedEnvironment, SeedTargetClassification } from '../seed-target-classification';
import type { SeedConfig, SeedMode } from '../seed-types';
import { seedDatabaseDiagnostic, SeedRunFailure, type FirstBuildOutcome } from './codes';
import { firstBuildTargetRefusal } from './target-binding';

type CodedOutcome = Extract<FirstBuildOutcome, { reason: string }>;
type PublicReason = CodedOutcome['reason'] | 'unknown-mode';

function publicReason(reason: PublicReason): string {
  switch (reason) {
    case 'role-cannot-see-all-rows':
    case 'ledger-not-full-journal':
    case 'schema-differs':
    case 'unexpected-rows':
    case 'pinned-rows-differ':
    case 'inventory-failed':
    case 'search-path-differs':
    case 'replication-role-differs':
    case 'split-target':
    case 'receipt-without-users':
    case 'first-build-target':
    case 'first-build-incomplete':
    case 'first-build-contended':
    case 'receipt-present':
    case 'not-journal-baseline':
    case 'existing-data':
    case 'rls-integration-env':
    case 'unknown-mode':
      return reason;
    default: {
      const unreachable: never = reason;
      throw new Error('Invalid seed decision', { cause: unreachable });
    }
  }
}

export type SeedCliDependencies = {
  assertSeedTargetAllowed: (
    env: SeedEnvironment,
    effectivePassword?: string
  ) => SeedTargetClassification;
  runGoldenFirstBuild: (config: SeedConfig) => Promise<FirstBuildOutcome>;
  exitSeed: (code: number) => Promise<unknown>;
  console: Pick<Console, 'log' | 'error'>;
};

export function parseMode(
  argv: readonly string[],
  output: SeedCliDependencies['console']
): SeedMode | undefined {
  const candidate = argv.find(arg => !arg.startsWith('--')) || 'e2e';
  switch (candidate) {
    case 'e2e':
    case 'golden':
    case 'full':
    case 'workload':
      return candidate;
    default:
      output.error('SEED_REFUSED reason=unknown-mode');
  }
}

export function refuseHostedRlsIntegration(
  env: NodeJS.ProcessEnv,
  hosted: boolean,
  output: SeedCliDependencies['console']
) {
  if (!hosted || env.REQUIRE_RLS_INTEGRATION !== '1') return false;
  output.error('SEED_REFUSED reason=rls-integration-env');
  return true;
}

function reportFirstBuildDecision(
  result: FirstBuildOutcome,
  hosted: boolean,
  output: SeedCliDependencies['console']
): number {
  const reason = 'reason' in result ? publicReason(result.reason) : undefined;
  if (result.action === 'refuse') {
    output.error(`SEED_REFUSED reason=${reason}`);
    return 1;
  }
  const reasonSuffix = reason ? ` reason=${reason}` : '';
  output.log(`🔍 Reset check: ${result.action}${reasonSuffix}`);
  if (result.action === 'block') {
    output.error(`SEED_BLOCKED reason=${reason}`);
    if (!hosted && result.detail) output.error(`Seed diagnostic: ${result.detail}`);
    return 1;
  }
  if (result.action === 'skip') {
    output.log('SEED_SKIPPED reason=receipt-present');
    return 0;
  }
  if (result.action === 'first-build') {
    output.log('✅ Seed Complete [golden]');
    return 0;
  }
  throw new SeedRunFailure('classify');
}

export async function decideFirstBuild(
  config: SeedConfig,
  env: NodeJS.ProcessEnv,
  targetClassification: SeedTargetClassification,
  deps: Pick<SeedCliDependencies, 'runGoldenFirstBuild'>,
  output: SeedCliDependencies['console']
): Promise<number> {
  const refused = firstBuildTargetRefusal(env, targetClassification);
  if (refused) {
    output.error(`SEED_REFUSED reason=${publicReason(refused)}`);
    return 1;
  }
  const result = await deps.runGoldenFirstBuild(config);
  return reportFirstBuildDecision(result, targetClassification === 'confirmed-non-local', output);
}

export type LegacyResetDecision = { action: 'seed' | 'skip' | 'block'; reason: string };

export function reportLegacyResetDecision(
  { action, reason }: LegacyResetDecision,
  output: SeedCliDependencies['console']
) {
  output.log(`🔍 Reset check: ${reason}`);
  if (action === 'skip') {
    output.log('⚠️  Skipping seed - data already exists. Use --reset to force.');
    return 0;
  }
  if (action === 'block') {
    output.error('❌ Seed blocked. Refusing to modify existing data without explicit reset.');
    return 1;
  }
}

export function reportSeedFailure(error: unknown, output: SeedCliDependencies['console']) {
  const stage = error instanceof SeedRunFailure ? error.stage : 'run';
  output.error(`SEED_FAILED stage=${stage}${seedDatabaseDiagnostic(error)}`);
}
