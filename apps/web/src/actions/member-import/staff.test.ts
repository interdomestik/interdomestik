// @vitest-environment node
import { boundedForm } from '@/lib/safe-action.upload';
import { authorizedSession, MEMBER_A, STAFF_A } from '@/test/safe-action-harness';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MEMBER_IMPORT_CLIENT_MAX_BYTES, MEMBER_IMPORT_FILE_KIND } from './limits';
import * as staffModule from './staff';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), open: vi.fn(), audit: vi.fn() }));
// The wrapper captures the intrinsic byte read when it loads, so the log is in place before that.
const byteReads = vi.hoisted(() => {
  const original = Object.getOwnPropertyDescriptor(Blob.prototype, 'arrayBuffer')!;
  const read = Blob.prototype.arrayBuffer;
  const sizes: number[] = [];
  Object.defineProperty(Blob.prototype, 'arrayBuffer', {
    ...original,
    value(this: Blob) {
      sizes.push(this.size);
      return Reflect.apply(read, this, []);
    },
  });
  return { sizes, restore: () => Object.defineProperty(Blob.prototype, 'arrayBuffer', original) };
});
vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeReadOnlySessionTenant: mocks.authorize,
}));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('./synthetic-context.server', () => ({ openStaffImports: mocks.open }));

byteReads.restore();
const { listStaffImports, previewAssignedImport, submitMemberImport, getStaffImportOutcome } =
  staffModule;
const portal = { list: vi.fn(), preview: vi.fn(), submit: vi.fn(), outcome: vi.fn() };
const retained = { entity: 'entity', key: 'key', intent: 'intent' };
const attempt = { ...retained, proof: 'proof', verified: 'yes' };

function form(fields: Record<string, string>, content = 'synthetic') {
  const data = new FormData();
  data.set('file', new File([content], 'private-name.csv', { type: 'text/csv' }));
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}
const operations = [
  ['list', () => listStaffImports({ page: 1 })],
  ['preview', () => previewAssignedImport(undefined, form({ mode: 'new', entity: 'entity' }))],
  ['submit', () => submitMemberImport(undefined, form(attempt))],
  ['outcome', () => getStaffImportOutcome(undefined, form(retained))],
] as const;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.audit.mockResolvedValue({ ok: true });
  mocks.authorize.mockResolvedValue(authorizedSession(STAFF_A));
  mocks.open.mockResolvedValue(portal);
  for (const operation of Object.values(portal))
    operation.mockResolvedValue({ ok: true, value: { status: 'unknown' } });
});

describe('staff member import actions', () => {
  it("exports only async functions, as a 'use server' module requires", () => {
    expect(new Set(Object.keys(staffModule))).toEqual(
      new Set([
        'getStaffImportOutcome',
        'listStaffImports',
        'previewAssignedImport',
        'submitMemberImport',
      ])
    );
    for (const value of Object.values(staffModule))
      expect(value.constructor.name).toBe('AsyncFunction');
  });

  it('rejects non-CSV metadata before reading bytes or opening Billing', async () => {
    const forms = [
      [previewAssignedImport, { mode: 'new', entity: 'entity' }],
      [submitMemberImport, attempt],
      [getStaffImportOutcome, retained],
    ] as const;
    byteReads.sizes.length = 0;
    for (const [run, fields] of forms) {
      for (const [name, type] of [
        ['wrong.pdf', 'application/pdf'],
        ['wrong.csv', 'application/pdf'],
        ['wrong.pdf', 'text/csv'],
        ['wrong.pdf', ''],
      ]) {
        const data = form(fields);
        data.set('file', new File(['synthetic'], name, { type }));
        expect(await run(undefined, data), `${name} ${type}`).toMatchObject({
          success: false,
          code: 'VALIDATION_ERROR',
        });
      }
    }
    expect(byteReads.sizes).toEqual([]);
    expect(mocks.open).not.toHaveBeenCalled();

    const csv = form({ mode: 'new', entity: 'entity' });
    csv.set('file', new File(['synthetic'], 'chosen.CSV'));
    await previewAssignedImport(undefined, csv);
    expect(byteReads.sizes).toContain('synthetic'.length);
    expect(portal.preview).toHaveBeenCalledOnce();
  });

  it('refuses a forged File at upload preflight', () => {
    byteReads.sizes.length = 0;
    const file: unknown = Object.create(File.prototype);
    expect(
      boundedForm(() => ({ kind: 'form', fields: { file } }), {
        field: 'file',
        maxBytes: MEMBER_IMPORT_CLIENT_MAX_BYTES,
        accept: MEMBER_IMPORT_FILE_KIND,
      })
    ).toMatchObject({ kind: 'invalid', failure: { issues: { file: 'too_big' } } });
    expect(byteReads.sizes).toEqual([]);
  });

  it.each(['name', 'type'] as const)('refuses an own %s before reading bytes', async key => {
    byteReads.sizes.length = 0;
    const data = form({ mode: 'new', entity: 'entity' });
    const getter = vi.fn(() => (key === 'name' ? 'chosen.csv' : 'text/csv'));
    Object.defineProperty(data.get('file'), key, { get: getter });

    expect(await previewAssignedImport(undefined, data)).toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(getter).not.toHaveBeenCalled();
    expect(byteReads.sizes).toEqual([]);
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it.each([
    ['File.prototype.name', File.prototype, 'name'],
    ['Blob.prototype.type', Blob.prototype, 'type'],
    ['File.prototype.type', File.prototype, 'type'],
  ] as const)(
    'refuses a replaced or shadowed %s getter before reading bytes',
    async (_, prototype, key) => {
      byteReads.sizes.length = 0;
      const data = form({ mode: 'new', entity: 'entity' });
      const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
      const getter = vi.fn(() => (key === 'name' ? 'chosen.csv' : 'text/csv'));
      Object.defineProperty(prototype, key, { get: getter, configurable: true });
      try {
        expect(await previewAssignedImport(undefined, data)).toMatchObject({
          code: 'VALIDATION_ERROR',
        });
      } finally {
        if (descriptor) Object.defineProperty(prototype, key, descriptor);
        else Reflect.deleteProperty(prototype, key);
      }
      expect(getter).not.toHaveBeenCalled();
      expect(byteReads.sizes).toEqual([]);
      expect(mocks.open).not.toHaveBeenCalled();
    }
  );

  it.each(operations)('admits primary staff only: %s', async (_name, run) => {
    for (const user of [
      MEMBER_A,
      { ...STAFF_A, role: 'agent' },
      { ...STAFF_A, role: 'admin' },
      { ...STAFF_A, role: 'tenant_admin' },
      { ...STAFF_A, role: 'branch_manager', branchId: 'branch-a' },
    ]) {
      mocks.authorize.mockResolvedValue(authorizedSession(user));
      expect(await run(), user.role).toMatchObject({ success: false, code: 'FORBIDDEN' });
    }
    mocks.authorize.mockResolvedValue(null);
    expect(await run()).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it.each(['tenantId', 'actor', 'role', 'assignmentId', 'digest', 'submittedAt', 'rows', 'viewer'])(
    'refuses an injected %s field',
    async field => {
      for (const [run, fields] of [
        [previewAssignedImport, { mode: 'new', entity: 'entity' }],
        [submitMemberImport, attempt],
        [getStaffImportOutcome, retained],
      ] as const)
        expect(await run(undefined, form({ ...fields, [field]: 'injected' }))).toMatchObject({
          code: 'VALIDATION_ERROR',
        });
      expect(mocks.open).not.toHaveBeenCalled();
    }
  );

  it('refuses a file one byte above the bound with zero byte reads and Billing calls', async () => {
    // An admitted upload is copied once by the wrapper: the log does see the actual actions.
    byteReads.sizes.length = 0;
    await previewAssignedImport(undefined, form({ mode: 'new', entity: 'entity' }));
    expect(byteReads.sizes).toEqual(['synthetic'.length]);
    byteReads.sizes.length = 0;
    mocks.open.mockClear();
    const content = 'x'.repeat(MEMBER_IMPORT_CLIENT_MAX_BYTES + 1);
    for (const [run, fields] of [
      [previewAssignedImport, { mode: 'new', entity: 'entity' }],
      [submitMemberImport, attempt],
      [getStaffImportOutcome, retained],
    ] as const)
      expect(await run(undefined, form(fields, content))).toMatchObject({
        code: 'VALIDATION_ERROR',
        issues: { file: 'too_big' },
      });
    expect(byteReads.sizes).toEqual([]);
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it('passes the original request to Billing and requires explicit self-verification', async () => {
    await previewAssignedImport(
      undefined,
      form({ mode: 'renew', predecessor: 'list-1', ...retained })
    );
    expect(portal.preview).toHaveBeenCalledWith({
      mode: 'renew',
      predecessor: 'list-1',
      bytes: new TextEncoder().encode('synthetic'),
      ...retained,
    });
    await submitMemberImport(undefined, form(attempt));
    expect(portal.submit).toHaveBeenCalledWith({
      ...retained,
      proof: 'proof',
      verified: true,
      predecessor: null,
      bytes: new TextEncoder().encode('synthetic'),
    });
    for (const fields of [
      { ...retained, proof: 'proof' },
      { ...attempt, verified: 'no' },
    ])
      expect(await submitMemberImport(undefined, form(fields))).toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    expect(portal.submit).toHaveBeenCalledOnce();
  });

  it.each([
    ['invalid', 'VALIDATION_ERROR'],
    ['stale', 'IMPORT_PROOF_STALE'],
    ['conflict', 'IMPORT_CONFLICT'],
    ['unknown', 'IMPORT_OUTCOME_UNKNOWN'],
    ['import_unavailable', 'SERVICE_UNAVAILABLE'],
    ['forbidden', 'NOT_FOUND'],
  ])('keeps %s distinct as %s', async (code, expected) => {
    portal.submit.mockResolvedValue({ ok: false, code });
    expect(await submitMemberImport(undefined, form(attempt))).toEqual({
      success: false,
      code: expected,
      error: expect.any(String),
    });
  });

  it('separates a lost session from an unavailable fixture', async () => {
    mocks.open.mockResolvedValue('forbidden');
    expect(await listStaffImports({ page: 1 })).toMatchObject({ code: 'NOT_FOUND' });
    mocks.open.mockResolvedValue('unavailable');
    expect(await listStaffImports({ page: 1 })).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(portal.list).not.toHaveBeenCalled();
  });

  it('keeps cells, file names and proof references out of the refusal record', async () => {
    portal.submit.mockResolvedValue({ ok: false, code: 'forbidden' });
    await submitMemberImport(undefined, form({ ...attempt, entity: 'secret-entity' }));
    expect(mocks.audit).toHaveBeenCalled();
    expect(JSON.stringify(mocks.audit.mock.calls.map(([event]) => event.metadata))).not.toMatch(
      /synthetic|private-name|secret-entity|intent|proof/u
    );
  });
});
