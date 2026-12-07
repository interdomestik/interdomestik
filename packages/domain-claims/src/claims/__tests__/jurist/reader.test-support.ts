import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import type postgres from 'postgres';
import type { JuristCaseReader } from '../../jurist-projection';
import { detail, list } from './select.test-support';
import { isNormalizedReference } from './reference.test-support';

export type JuristBinding = Readonly<{ tenantId: string; principalId: string }>;
export type JuristTransaction = postgres.TransactionSql;
export type JuristHooks = {
  beforeLock?: (pid: number) => Promise<void>;
  afterLock?: () => Promise<void>;
  materialized?: () => Promise<void>;
  protectedRead?: () => void;
};

const identifier = (input: unknown): input is string =>
  typeof input === 'string' && /^[^\s\x00-\x1f\x7f]{1,128}$/u.test(input);
const record = (input: unknown): input is Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input);

export function admitJurist(
  authority: TenantAuthority,
  binding: JuristBinding,
  now: number
): JuristBinding | null {
  try {
    const sealed = readTenantAuthority(authority, now);
    return sealed.purpose === 'session' &&
      sealed.tenantId === binding.tenantId &&
      sealed.accessTenantId === binding.tenantId &&
      identifier(binding.tenantId) &&
      sealed.principal?.role === 'legal' &&
      sealed.principal.userId === binding.principalId &&
      identifier(binding.principalId) &&
      sealed.principal.agentId === null
      ? binding
      : null;
  } catch {
    return null;
  }
}

export function parseReference(input: unknown): string | null {
  return record(input) && Object.keys(input).length === 1 && isNormalizedReference(input.reference)
    ? input.reference
    : null;
}

export function parsePage(input: unknown): { limit: number; after?: string } | null {
  if (
    !record(input) ||
    Object.keys(input).some(key => !['limit', 'after'].includes(key)) ||
    !Number.isSafeInteger(input.limit) ||
    Number(input.limit) < 1 ||
    Number(input.limit) > 100 ||
    (input.after !== undefined && !isNormalizedReference(input.after))
  )
    return null;
  return input.after === undefined
    ? { limit: Number(input.limit) }
    : { limit: Number(input.limit), after: input.after as string };
}

export const juristLockKey = (tenantId: string) => JSON.stringify(['d1-jurist', tenantId]);
const denied = (code: 'forbidden' | 'invalid' | 'unavailable') => ({ ok: false, code }) as const;

/** Synthetic adapter. Production exposes only the type contract. */
export function createJuristReader(
  client: postgres.Sql,
  binding: JuristBinding,
  options: JuristHooks & { now?: () => number } = {}
): JuristCaseReader {
  if (!process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
    throw new Error('D1 jurist proof requires a test runner');
  }
  const now = options.now ?? Date.now;
  async function read<T>(authority: TenantAuthority, work: (tx: JuristTransaction) => Promise<T>) {
    if (!admitJurist(authority, binding, now())) return denied('forbidden');
    try {
      return await client.begin('isolation level read committed', async tx => {
        await tx`set local statement_timeout = '5s'`;
        await tx`set local lock_timeout = '3s'`;
        const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
        await options.beforeLock?.(pid);
        await tx`select pg_advisory_xact_lock_shared(hashtextextended(${juristLockKey(binding.tenantId)}, 0))`;
        if (!admitJurist(authority, binding, now())) return denied('forbidden');
        await tx`select set_config('app.current_tenant_id', ${binding.tenantId}, true),
          set_config('app.current_access_tenant_id', ${binding.tenantId}, true),
          set_config('app.current_actor_id', ${binding.principalId}, true)`;
        await options.afterLock?.();
        options.protectedRead?.();
        const result = await work(tx);
        await options.materialized?.();
        return result;
      });
    } catch {
      return denied('unavailable');
    }
  }
  return {
    async list(authority, query) {
      if (!admitJurist(authority, binding, now())) return denied('forbidden');
      const page = parsePage(query);
      if (!page) return denied('invalid');
      return read(authority, tx => list(tx, page));
    },
    async detail(authority, query) {
      if (!admitJurist(authority, binding, now())) return denied('forbidden');
      const reference = parseReference(query);
      if (!reference) return denied('invalid');
      return read(authority, tx => detail(tx, reference));
    },
  };
}
