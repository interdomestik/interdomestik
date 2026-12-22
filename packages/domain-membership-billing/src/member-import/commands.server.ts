import {
  isTenantAuthority,
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { importMac } from './mac.server';
import {
  liveSession,
  Refusal,
  requestSchema,
  requireFact,
  type PortalCheck,
  type Request,
  type Scope,
  type SyntheticEvidence,
} from './protocol.server';

function databaseCode(error: unknown): string | undefined {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string')
    return error.code;
  if (
    error instanceof Error &&
    error.cause instanceof Error &&
    'code' in error.cause &&
    typeof error.cause.code === 'string'
  )
    return error.cause.code;
}

async function run(s: Scope, q: Request, lookup: boolean) {
  // Load the principal transaction only after configuration, input and session checks.
  const { attempt } = await import('./attempt.server');
  try {
    return await attempt(s, q, lookup ? 'lookup' : 'write');
  } catch (error) {
    if (error instanceof Refusal || lookup) throw error;
    const code = databaseCode(error);
    if (code === '42501') throw new Refusal('forbidden');
    if (code === '23505') return attempt(s, q, 'race');
    if (code?.startsWith('23')) throw new Refusal('conflict');
    // A lost acknowledgement cannot authorize another write. Reconcile on a fresh connection.
    const found = attempt(s, q, 'lookup');
    // The write may have committed, so the portal must not read a refused lookup as its refusal.
    return s.portal
      ? found.catch(() => {
          throw new Refusal('import_unavailable');
        })
      : found;
  }
}

/** Checks configuration, then `target` supplies the parsed role and entity before any session read. */
export async function openScope<Q extends { entity: string }>(
  authority: TenantAuthority,
  provider: SyntheticEvidence,
  target: () => { role: Scope['role']; q: Q }
): Promise<{ scope: Scope; q: Q }> {
  requireFact(isTenantAuthority(authority), 'forbidden');
  const {
    tenantId: tenant,
    accessTenantId,
    purpose,
    principal: actor,
  } = readTenantAuthority(authority);
  const mac = importMac(tenant);
  requireFact(mac && provider?.kind === 'synthetic', 'import_unavailable');
  const { role, q } = target();
  requireFact(
    purpose === 'session' && tenant === accessTenantId && actor?.role === role,
    'forbidden'
  );
  requireFact(await liveSession(authority, provider, tenant), 'forbidden');
  return {
    scope: { tenant, actor: actor.userId, role, authority, entity: q.entity, mac, provider },
    q,
  };
}

function parseRequest(input: unknown) {
  const parsed = requestSchema.safeParse(input);
  requireFact(parsed.success, 'invalid');
  return parsed.data;
}

async function command(
  authority: TenantAuthority,
  provider: SyntheticEvidence,
  input: unknown,
  lookup: boolean,
  portal?: PortalCheck
) {
  try {
    const { scope, q } = await openScope(authority, provider, () => {
      const request = parseRequest(input);
      return { role: request.operation === 'submit' ? 'staff' : 'tenant_admin', q: request };
    });
    return await run({ ...scope, portal }, q, lookup);
  } catch (error) {
    return {
      ok: false,
      code: error instanceof Refusal ? error.code : 'import_unavailable',
    } as const;
  }
}

export function executeImport(
  authority: TenantAuthority,
  provider: SyntheticEvidence,
  input: unknown,
  portal?: PortalCheck
) {
  return command(authority, provider, input, false, portal);
}

export function lookupImportOutcome(
  authority: TenantAuthority,
  provider: SyntheticEvidence,
  input: unknown
) {
  return command(authority, provider, input, true);
}
