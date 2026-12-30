// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), arrayBuffer: vi.fn() }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({
  writeAuditEvent: vi.fn(() => Promise.resolve({ ok: true })),
}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), setUser: vi.fn(), setTag: vi.fn() }));

const readBytes = Blob.prototype.arrayBuffer;
const byteReadDescriptor = Object.getOwnPropertyDescriptor(Blob.prototype, 'arrayBuffer')!;
Object.defineProperty(Blob.prototype, 'arrayBuffer', {
  ...byteReadDescriptor,
  value: function (this: Blob) {
    return mocks.arrayBuffer(this) ?? Reflect.apply(readBytes, this, []);
  },
});
const { defineFormAction } = await import('./safe-action');
Object.defineProperty(Blob.prototype, 'arrayBuffer', byteReadDescriptor);

function upload(bytes = 'abc', type = 'image/png') {
  const file = new File([bytes], 'image.png', { type, lastModified: 123 });
  const form = new FormData();
  form.append('file', file);
  return { file, form };
}

describe('pre-copy upload bound', () => {
  const LIMIT = 2 * 1024 * 1024 - 16 * 1024;
  const handled = vi.fn((input: { file: File; note?: string }) => Promise.resolve(input.file.size));
  const bounded = defineFormAction({
    name: 'guard.bounded-upload',
    basis: { kind: 'role', roles: ['staff'] },
    subject: { type: 'none' },
    upload: { field: 'file', maxBytes: LIMIT },
    input: z.strictObject({ file: z.file().max(LIMIT), note: z.string().optional() }),
    handler: handled,
  });
  beforeEach(() => {
    mocks.authorize.mockReset().mockResolvedValue(authorizedSession(STAFF_A));
    mocks.arrayBuffer.mockReset();
    handled.mockClear();
  });

  it('refuses one byte above the bound without a byte read or a handler call', async () => {
    const { form } = upload('x'.repeat(LIMIT + 1));
    expect(await bounded(undefined, form)).toMatchObject({
      code: 'VALIDATION_ERROR',
      issues: { file: 'too_big' },
    });
    expect(mocks.arrayBuffer).not.toHaveBeenCalled();
    expect(handled).not.toHaveBeenCalled();
  });

  it('admits the exact bound and copies the file once', async () => {
    const { file, form } = upload('x'.repeat(LIMIT));
    form.append('note', 'text');
    expect(await bounded(undefined, form)).toEqual({ success: true, data: LIMIT });
    expect(mocks.arrayBuffer).toHaveBeenCalledExactlyOnceWith(file);
  });

  it('answers a role refusal before it looks at the file', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession({ ...STAFF_A, role: 'agent' }));
    const { form } = upload('x'.repeat(LIMIT + 1));
    expect(await bounded(undefined, form)).toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.arrayBuffer).not.toHaveBeenCalled();
  });

  it.each<[string, (form: FormData, file: File) => void]>([
    ['a duplicate scalar', form => ['a', 'b'].forEach(value => form.append('note', value))],
    ['a duplicate file', (form, file) => form.append('file', file)],
    ['a second file in a text field', (form, file) => form.append('note', file)],
    ['a text value in the file field', form => form.set('file', 'text')],
    ['a missing file', form => form.delete('file')],
  ])('refuses %s without a byte read', async (_name, change) => {
    const { file, form } = upload();
    change(form, file);
    expect(await bounded(undefined, form)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mocks.arrayBuffer).not.toHaveBeenCalled();
    expect(handled).not.toHaveBeenCalled();
  });

  it('refuses an own size, an own File.prototype size and a replaced Blob getter', async () => {
    const spy = vi.fn(() => 1);
    const own = upload('x'.repeat(LIMIT + 1));
    Object.defineProperty(own.file, 'size', { get: spy, configurable: true });
    expect(await bounded(undefined, own.form)).toMatchObject({ code: 'VALIDATION_ERROR' });

    const blob = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!;
    for (const [prototype, restore] of [
      [File.prototype, () => Reflect.deleteProperty(File.prototype, 'size')],
      [Blob.prototype, () => Object.defineProperty(Blob.prototype, 'size', blob)],
    ] as const) {
      const { form } = upload('x'.repeat(LIMIT + 1));
      Object.defineProperty(prototype, 'size', { get: spy, configurable: true });
      try {
        expect(await bounded(undefined, form)).toMatchObject({ code: 'VALIDATION_ERROR' });
      } finally {
        restore();
      }
    }
    expect(spy).not.toHaveBeenCalled();
    expect(mocks.arrayBuffer).not.toHaveBeenCalled();
  });

  it('rejects a bound that names no required form file', () => {
    const definition = {
      name: 'guard.bad-bound',
      basis: { kind: 'role', roles: ['staff'] },
      subject: { type: 'none' },
      input: z.strictObject({ file: z.file(), note: z.string() }),
      handler: () => Promise.resolve(null),
    } as const;
    for (const bound of [
      { field: 'note', maxBytes: 1 },
      { field: 'other', maxBytes: 1 },
      { field: 'file', maxBytes: 0 },
    ])
      expect(() => defineFormAction({ ...definition, upload: bound })).toThrow('upload must');
  });
});
