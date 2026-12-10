import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { vehicleCaseScope } from './vehicle-transition-evidence-scope';

const dialect = new PgDialect();
const staff = {
  tenantId: 'tenant-1',
  accessTenantId: 'tenant-1',
  purpose: 'session',
  principal: { userId: 'staff-1', role: 'staff', branchId: 'branch-1' },
} as never;
const lead = {
  tenantId: 'tenant-1',
  accessTenantId: 'tenant-1',
  purpose: 'session',
  principal: { userId: 'lead-1', role: 'tenant_admin', branchId: null },
} as never;

describe('vehicle case scope carried by the evidence statements themselves', () => {
  it('binds the claim, tenant, submitted state, assignee and home access in one predicate', () => {
    const query = dialect.sqlToQuery(vehicleCaseScope(staff, 'claim-1')!);
    const sql = query.sql.replaceAll(/\s+/gu, ' ');
    expect(query.params).toEqual(
      expect.arrayContaining(['claim-1', 'tenant-1', 'staff-1', 'branch-1'])
    );
    expect(sql).toContain('"claim"."id" =');
    expect(sql).toContain('"claim"."tenant_id" =');
    expect(sql).toContain('"claim"."branch_id" =');
    expect(sql).toContain('"claim"."staffId" =');
    expect(sql).toContain('"claim"."access_tenant_id" is null or "claim"."access_tenant_id" =');
    // A draft is never staff work: the lifecycle pair must not read as a draft.
    expect(sql).toContain("'draft'");
  });

  it('keeps the office lead tenant-wide without an assignee predicate', () => {
    const query = dialect.sqlToQuery(vehicleCaseScope(lead, 'claim-1')!);
    expect(query.sql).not.toContain('"staffId"');
    expect(query.params).toEqual(expect.arrayContaining(['claim-1', 'tenant-1']));
  });
});
