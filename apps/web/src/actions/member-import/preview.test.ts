import { authorizedSession, MEMBER_A, STAFF_A } from '@/test/safe-action-harness';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MEMBER_IMPORT_PREVIEW_MAX_BYTES, MEMBER_IMPORT_TEMPLATE_MAX_BYTES } from './limits';
import * as previewModule from './preview';
import { previewMemberImportFormat } from './preview';

const mocks = vi.hoisted(() => ({
  parse: vi.fn(),
  real: undefined as unknown as (...args: never[]) => unknown,
  authorize: vi.fn(),
  getSession: vi.fn(),
  audit: vi.fn(),
  transact: vi.fn(),
}));
vi.mock('@interdomestik/domain-membership-billing/member-import/preview', async importOriginal => {
  const original =
    await importOriginal<
      typeof import('@interdomestik/domain-membership-billing/member-import/preview')
    >();
  mocks.real = original.previewMemberImportFile as typeof mocks.real;
  return { previewMemberImportFile: mocks.parse };
});
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/lib/auth.server', () => ({ getCachedSession: mocks.getSession }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.transact,
}));

// The published v1 header and limits (template.ts); the validator itself is private to Billing.
const HEADER =
  'first_name,last_name,email,phone,preferred_language,source,company_agreement_reference,start_date,paid_through_date,payment_reference\r\n';
const TEMPLATE_MAX_BYTES = MEMBER_IMPORT_TEMPLATE_MAX_BYTES;
const ADMIN_A = { ...STAFF_A, role: 'admin' };
const row = (email: string, start = '2026-01-01', paidThrough = '2099-12-31') =>
  `Test,Person,${email},,sq,direct,,${start},${paidThrough},REF-${email.length}`;
const csv = (...rows: string[]) => HEADER + rows.join('\r\n');

function formWith(content: BlobPart, name = 'list.csv', extra: Record<string, string> = {}) {
  const form = new FormData();
  form.set('file', new File([content], name, { type: 'text/csv' }));
  for (const [key, value] of Object.entries(extra)) form.set(key, value);
  return form;
}

describe('memberImport.previewFormat action', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.parse.mockImplementation(mocks.real);
    mocks.audit.mockResolvedValue({ ok: true });
  });

  it("exports only async functions, as a 'use server' module requires", () => {
    const values = Object.values(previewModule);
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) {
      expect(typeof value).toBe('function');
      expect((value as { constructor: { name: string } }).constructor.name).toBe('AsyncFunction');
    }
  });

  it.each([
    MEMBER_A,
    STAFF_A,
    { ...STAFF_A, role: 'agent' },
    { ...STAFF_A, role: 'branch_manager', branchId: 'branch-a' },
    { ...STAFF_A, role: 'super_admin' },
  ])('refuses $role before reading the file', async user => {
    mocks.authorize.mockResolvedValue(authorizedSession(user));
    const file = new File([csv(row('a@example.invalid'))], 'list.csv');
    const arrayBuffer = vi.spyOn(file, 'arrayBuffer');
    const form = new FormData();
    form.set('file', file);
    await expect(previewMemberImportFormat(undefined, form)).resolves.toMatchObject({
      success: false,
      code: 'FORBIDDEN',
    });
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it.each([undefined, null])('refuses a session without tenant authority (%s)', async none => {
    mocks.authorize.mockResolvedValue(none);
    await expect(
      previewMemberImportFormat(undefined, formWith(csv(row('a@example.invalid'))))
    ).resolves.toMatchObject({ success: false });
    expect(mocks.transact).not.toHaveBeenCalled();
  });

  it('refuses an injected tenant or identity field', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(ADMIN_A));
    const form = formWith(csv(row('a@example.invalid')), 'list.csv', { tenantId: 'tenant-b' });
    await expect(previewMemberImportFormat(undefined, form)).resolves.toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
  });

  it.each(['admin', 'tenant_admin'])(
    'accepts a valid sheet from %s and writes nothing',
    async role => {
      mocks.authorize.mockResolvedValue(authorizedSession({ ...STAFF_A, role }));
      const result = await previewMemberImportFormat(
        undefined,
        formWith(csv(row('a@example.invalid'), row('bb@example.invalid')))
      );
      expect(result).toEqual({
        success: true,
        data: { preview: { ok: true, version: 1, rowCount: 2 } },
      });
      expect(mocks.transact).not.toHaveBeenCalled();
    }
  );

  it('groups issues by physical line and never returns cell values', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(ADMIN_A));
    const result = await previewMemberImportFormat(
      undefined,
      formWith(
        csv(
          row('ok@example.invalid'),
          row('not-an-email'),
          row('ok@example.invalid', '2000-01-01', '2001-01-01')
        )
      )
    );
    expect(result).toEqual({
      success: true,
      data: {
        preview: {
          ok: false,
          lines: [
            { line: 3, issues: [{ code: 'field', field: 'email' }] },
            { line: 4, issues: [{ code: 'expired' }, { code: 'duplicate' }] },
          ],
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain('example.invalid');
  });

  it('flags a duplicate email within one sheet and treats each upload independently', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(ADMIN_A));
    const sheet = csv(row('same@example.invalid'), row('same@example.invalid'));
    const first = await previewMemberImportFormat(undefined, formWith(sheet));
    const second = await previewMemberImportFormat(
      undefined,
      formWith(csv(row('same@example.invalid')))
    );
    expect(first).toMatchObject({
      data: { preview: { ok: false, lines: [{ line: 3, issues: [{ code: 'duplicate' }] }] } },
    });
    // Cross-list clearance needs stored lists and belongs to the approval slice.
    expect(second).toMatchObject({ data: { preview: { ok: true, rowCount: 1 } } });
    expect(mocks.transact).not.toHaveBeenCalled();
  });

  it.each([
    ['a wrong header', 'first,last\r\nA,B', { line: 1, code: 'header' }],
    ['invalid UTF-8', new Uint8Array([0xff, 0xfe, 0xfd]), { line: 1, code: 'encoding' }],
    ['a sheet without rows', HEADER, { line: 2, code: 'empty' }],
  ] as const)(
    'reports %s as a file issue without echoing content',
    async (_name, content, issue) => {
      mocks.authorize.mockResolvedValue(authorizedSession(ADMIN_A));
      await expect(
        previewMemberImportFormat(undefined, formWith(content as BlobPart))
      ).resolves.toEqual({
        success: true,
        data: {
          preview: { ok: false, lines: [{ line: issue.line, issues: [{ code: issue.code }] }] },
        },
      });
    }
  );

  it('reports a sheet over the template size as a limit issue', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(ADMIN_A));
    const size = TEMPLATE_MAX_BYTES + 1;
    await expect(previewMemberImportFormat(undefined, formWith('x'.repeat(size)))).resolves.toEqual(
      {
        success: true,
        data: { preview: { ok: false, lines: [{ line: 1, issues: [{ code: 'limit' }] }] } },
      }
    );
  });

  it('answers a sheet over the template size without parsing it', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(ADMIN_A));
    await expect(
      previewMemberImportFormat(undefined, formWith('x'.repeat(TEMPLATE_MAX_BYTES + 1)))
    ).resolves.toMatchObject({
      data: { preview: { ok: false, lines: [{ line: 1, issues: [{ code: 'limit' }] }] } },
    });
    expect(mocks.parse).not.toHaveBeenCalled();
  });

  it('refuses a file above the hard bound before parsing it', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(ADMIN_A));
    await expect(
      previewMemberImportFormat(
        undefined,
        formWith('x'.repeat(MEMBER_IMPORT_PREVIEW_MAX_BYTES + 1))
      )
    ).resolves.toMatchObject({ success: false, code: 'VALIDATION_ERROR' });
    expect(mocks.parse).not.toHaveBeenCalled();
  });

  it('keeps cell values out of the audit sink', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(ADMIN_A));
    await previewMemberImportFormat(undefined, formWith(csv(row('x@example.invalid'), row('bad'))));
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain('example.invalid');
  });

  it.each([
    ['no file field', new FormData()],
    [
      'a text field instead of a file',
      (() => {
        const f = new FormData();
        f.set('file', 'a,b');
        return f;
      })(),
    ],
  ])('refuses %s', async (_name, form) => {
    mocks.authorize.mockResolvedValue(authorizedSession(ADMIN_A));
    await expect(previewMemberImportFormat(undefined, form)).resolves.toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
  });
});
