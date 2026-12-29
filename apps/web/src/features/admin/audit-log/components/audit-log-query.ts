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

/** Reuse the audit list's own filters for pagination and for the return from a payment. */
export function buildAuditLogQuery(
  filters: { action?: string; from?: string; to?: string },
  cursor?: { createdAt: string; id: string }
): URLSearchParams {
  const query = new URLSearchParams();
  if (filters.action) query.set('action', filters.action);
  if (filters.from) query.set('from', filters.from);
  if (filters.to) query.set('to', filters.to);
  if (cursor) {
    query.set('beforeCreatedAt', cursor.createdAt);
    query.set('beforeId', cursor.id);
  }
  return query;
}

export function auditLogReturnHref(search: AuditLogSearchInput & { audit?: string | string[] }) {
  if (search.audit !== '1') return null;
  const parsed = parseAuditLogSearch(search);
  if (!parsed.success) return null;
  const query = buildAuditLogQuery(parsed.filters, parsed.cursor).toString();
  return query ? `/admin/audit-log?${query}` : '/admin/audit-log';
}
