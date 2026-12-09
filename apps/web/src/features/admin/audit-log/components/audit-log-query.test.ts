import { describe, expect, it } from 'vitest';
import { parseAuditLogSearch } from './audit-log-query';

describe('parseAuditLogSearch', () => {
  it('reads filters and a complete cursor, ignoring other parameters', () => {
    expect(
      parseAuditLogSearch({
        action: 'a',
        from: '2026-12-01',
        beforeCreatedAt: 't',
        beforeId: 'i',
        ...({ tenantId: 'x' } as object),
      })
    ).toEqual({
      success: true,
      filters: { action: 'a', from: '2026-12-01', to: undefined },
      cursor: { createdAt: 't', id: 'i' },
    });
  });
  it('treats empty input as the first page', () => {
    expect(parseAuditLogSearch()).toMatchObject({ success: true, cursor: undefined });
  });
  it.each([{ beforeId: 'i' }, { beforeCreatedAt: 't' }, { action: ['a', 'b'] }])(
    'rejects %j',
    input => {
      expect(parseAuditLogSearch(input)).toEqual({ success: false });
    }
  );
});
