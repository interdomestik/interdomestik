/**
 * Route-local admission for the neutral single password-login entry.
 *
 * Admission is an allowlist of exactly one host: this release's door (lib/tenant/door-request.ts).
 * Production admits only `interdomestik.com`. Every other host — `www.`, `app.`, retired `ida.`,
 * former tenant hosts, generated deployment names, loopback names, configured values, unknown
 * hosts — is refused, with no fallback to tenant-scoped sign-in from a host, cookie, header,
 * query or default tenant. Admission never derives a tenant. Credential, origin and session
 * verification stay with the auth provider.
 */
import { evaluateDoorRequest } from '@/lib/tenant/door-request';

export type NeutralSignInHostDecision = 'admitted' | 'rejected_neutral_candidate';

/**
 * `admitted` requires the release's exact door as the direct `Host`, any `x-forwarded-host`
 * agreeing exactly, and a valid door configuration. Anything else is a rejected candidate that the
 * caller must terminate.
 */
export function resolveNeutralEmailSignInHost(
  headers: Pick<Headers, 'get'>,
  env: Readonly<NodeJS.Dict<string>> = process.env
): NeutralSignInHostDecision {
  return evaluateDoorRequest(headers, env).ok ? 'admitted' : 'rejected_neutral_candidate';
}
