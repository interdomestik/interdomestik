type Param = string | string[] | undefined;

export type AuditLogSearchInput = Readonly<{
  action?: string | string[];
  from?: string | string[];
  to?: string | string[];
  beforeCreatedAt?: string | string[];
  beforeId?: string | string[];
}>;

const one = (value: Param): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

/**
 * Reads the filter and cursor fields from the search parameters; every other parameter (tenant,
 * role, limit) is ignored. A repeated or half-given cursor is rejected, never guessed.
 */
export function parseAuditLogSearch(input: AuditLogSearchInput = {}) {
  const repeated = [input.action, input.from, input.to, input.beforeCreatedAt, input.beforeId].some(
    Array.isArray
  );
  const createdAt = one(input.beforeCreatedAt);
  const id = one(input.beforeId);
  if (repeated || Boolean(createdAt) !== Boolean(id)) return { success: false as const };
  const action = one(input.action);
  const from = one(input.from);
  const to = one(input.to);
  return {
    success: true as const,
    filters: { action, from, to },
    cursor: createdAt && id ? { createdAt, id } : undefined,
  };
}
