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
    return attempt(s, q, 'lookup');
  }
}

async function command(
  authority: TenantAuthority,
  provider: SyntheticEvidence,
  input: unknown,
  lookup: boolean
) {
  try {
    requireFact(isTenantAuthority(authority), 'forbidden');
    const {
      tenantId: tenant,
      accessTenantId,
      purpose,
      principal: actor,
    } = readTenantAuthority(authority);
    const mac = importMac(tenant);
    requireFact(mac && provider?.kind === 'synthetic', 'import_unavailable');
    const parsed = requestSchema.safeParse(input);
    requireFact(parsed.success, 'invalid');
    const q = parsed.data;
    const role = q.operation === 'submit' ? 'staff' : 'tenant_admin';
    requireFact(
      purpose === 'session' && tenant === accessTenantId && actor?.role === role,
      'forbidden'
    );
    requireFact(await liveSession(authority, provider, tenant), 'forbidden');
    return await run(
      { tenant, actor: actor.userId, role, authority, entity: q.entity, mac, provider },
      q,
      lookup
    );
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
  input: unknown
) {
  return command(authority, provider, input, false);
}

export function lookupImportOutcome(
  authority: TenantAuthority,
  provider: SyntheticEvidence,
  input: unknown
) {
  return command(authority, provider, input, true);
}
