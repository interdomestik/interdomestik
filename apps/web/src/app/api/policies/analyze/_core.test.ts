import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { analyzePolicyCore, AnalyzePolicyDeps } from './_core';

const mockDeps: AnalyzePolicyDeps = {
  uploadFile: vi.fn().mockResolvedValue({ ok: true, filePath: 'mock/path' }),
  queuePolicyAnalysis: vi.fn().mockResolvedValue({ policyId: 'policy-1', runId: 'run-1' }),
  emitRequestedRun: vi.fn().mockResolvedValue(undefined),
  markRunDispatchFailed: vi.fn().mockResolvedValue(undefined),
};

const mockFile = (name: string, type: string, size = 1000) => {
  return {
    name,
    type,
    size,
    arrayBuffer: async () => new ArrayBuffer(8),
  } as unknown as File;
};

const mockBuffer = Buffer.from('mock');
const authority = mintTestTenantAuthority('t1', {
  purpose: 'session',
  userId: 'u1',
  role: 'member',
});
const mockSession = { userId: 'u1', authority };

describe('analyzePolicyCore', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['agent', 'u1'],
    ['member', 'another-user'],
  ])('refuses a %s authority for %s before upload or queueing', async (role, userId) => {
    const result = await analyzePolicyCore({
      file: mockFile('policy.pdf', 'application/pdf'),
      buffer: mockBuffer,
      session: {
        userId: 'u1',
        authority: mintTestTenantAuthority('t1', { purpose: 'session', userId, role }),
      },
      deps: mockDeps,
    });
    expect(result).toEqual({ ok: false, code: 'FORBIDDEN', message: 'Forbidden' });
    expect(mockDeps.uploadFile).not.toHaveBeenCalled();
    expect(mockDeps.queuePolicyAnalysis).not.toHaveBeenCalled();
    expect(mockDeps.emitRequestedRun).not.toHaveBeenCalled();
  });

  it('returns BAD_REQUEST for invalid input file', async () => {
    const result = await analyzePolicyCore({
      file: mockFile('test.exe', 'application/x-msdownload'),
      buffer: mockBuffer,
      session: mockSession,
      deps: mockDeps,
    });
    expect(result).toEqual({
      ok: false,
      code: 'BAD_REQUEST',
      message: expect.stringContaining('Only PDF'),
    });
  });

  it('returns PAYLOAD_TOO_LARGE for huge files', async () => {
    const result = await analyzePolicyCore({
      file: mockFile('large.pdf', 'application/pdf', 999_999_999),
      buffer: mockBuffer,
      session: mockSession,
      deps: mockDeps,
    });
    expect(result).toEqual({ ok: false, code: 'PAYLOAD_TOO_LARGE', message: 'File too large' });
  });

  it('queues a valid upload for background analysis', async () => {
    const result = await analyzePolicyCore({
      file: mockFile('policy.jpg', 'image/jpeg'),
      buffer: mockBuffer,
      session: mockSession,
      deps: mockDeps,
    });

    expect(mockDeps.uploadFile).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1' }));
    expect(mockDeps.queuePolicyAnalysis).toHaveBeenCalledWith(
      expect.objectContaining({
        authority,
        userId: 'u1',
        fileUrl: 'mock/path',
        fileName: 'policy.jpg',
        mimeType: 'image/jpeg',
        fileSize: 1000,
      })
    );
    expect(vi.mocked(mockDeps.queuePolicyAnalysis).mock.calls[0]?.[0].authority).toBe(authority);
    expect(mockDeps.emitRequestedRun).toHaveBeenCalledWith({
      runId: 'run-1',
      tenantId: 't1',
      policyId: 'policy-1',
      userId: 'u1',
    });
    expect(result).toEqual({
      ok: true,
      data: {
        success: true,
        policyId: 'policy-1',
        runId: 'run-1',
        status: 'queued',
      },
    });
  });

  it('marks the queued run failed when event dispatch fails', async () => {
    vi.mocked(mockDeps.emitRequestedRun).mockRejectedValueOnce(new Error('Inngest unavailable'));

    const result = await analyzePolicyCore({
      file: mockFile('policy.jpg', 'image/jpeg'),
      buffer: mockBuffer,
      session: mockSession,
      deps: mockDeps,
    });

    expect(mockDeps.markRunDispatchFailed).toHaveBeenCalledWith({
      authority,
      runId: 'run-1',
      message: 'Inngest unavailable',
    });
    expect(vi.mocked(mockDeps.markRunDispatchFailed).mock.calls[0]?.[0].authority).toBe(authority);
    expect(result).toEqual({
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Failed to queue policy analysis: Inngest unavailable',
    });
  });

  it('returns a stable internal error message for unexpected failures', async () => {
    vi.mocked(mockDeps.uploadFile).mockRejectedValueOnce(new Error('storage offline'));

    const result = await analyzePolicyCore({
      file: mockFile('policy.pdf', 'application/pdf'),
      buffer: mockBuffer,
      session: mockSession,
      deps: mockDeps,
    });

    expect(result).toEqual(
      expect.objectContaining({
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Internal error while analyzing policy: storage offline',
      })
    );
  });
});
