import { hostedAuthHosts, type HostedAuthEnvironment } from '../auth/deployment-hosts';
import { releaseClass } from '../runtime-environment';
import { hostedSettingProblems, REQUIRED_NAMES } from './hosted-settings';
import {
  databaseAddress,
  projectRefOf,
  type SettingProblem,
  type SettingsEnv,
} from './setting-rules';

/** One line of the start log. It names settings and public identities, never a secret value. */
export type StartupSettingsReport = Readonly<{
  kind: 'startup-settings';
  version: 1;
  release: HostedAuthEnvironment;
  door: string | null;
  signInHosts: readonly string[];
  publicTenant: string | null;
  projectRef: string | null;
  tenantLogin: string | null;
  checked: readonly string[];
  problems: readonly SettingProblem[];
}>;

export const REPORT_PREFIX = '[startup-settings]';

export function startupSettingsReport(
  env: SettingsEnv,
  release: HostedAuthEnvironment,
  built: SettingsEnv = {}
): StartupSettingsReport {
  return {
    kind: 'startup-settings',
    version: 1,
    release,
    door: env.NEXT_PUBLIC_APP_URL || built.NEXT_PUBLIC_APP_URL || null,
    signInHosts: hostedAuthHosts(release),
    publicTenant: env.DEFAULT_PUBLIC_TENANT_ID || null,
    projectRef: projectRefOf(env.NEXT_PUBLIC_SUPABASE_URL || built.NEXT_PUBLIC_SUPABASE_URL),
    tenantLogin: databaseAddress(env.DATABASE_URL_RLS)?.login ?? null,
    checked: REQUIRED_NAMES,
    problems: hostedSettingProblems(env, release, built),
  };
}

/**
 * Prints the settings report of a hosted release and stops a production start that has a problem.
 * Staging prints the same report and starts: its record is read before the rehearsal.
 */
export function assertStartupSettings(
  env: SettingsEnv,
  built: SettingsEnv,
  print: (line: string) => void
): void {
  const release = releaseClass(env);
  if (release !== 'production' && release !== 'staging') return;
  const report = startupSettingsReport(env, release, built);
  print(`${REPORT_PREFIX} ${JSON.stringify(report)}`);
  if (release === 'production' && report.problems.length > 0) {
    const named = report.problems.map(({ name, reason }) => `${name} (${reason})`);
    throw new Error(`Production release refuses to start: ${named.join(', ')}`);
  }
}
