import '@/test/member-acceptance.test-support';
import { MULTIPART, sameOriginWriteHeaders } from '@/test/session-write.test-support';
import { afterEach, beforeEach, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  getSession: vi.fn(),
  enforceRateLimit: vi.fn(),
  analyzePolicyImages: vi.fn(),
  analyzePolicyText: vi.fn(),
  inngestSend: vi.fn(),
  upload: vi.fn(),
  returning: vi.fn(),
  values: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  transaction: vi.fn(),
  withTenantContext: vi.fn(),
  captureException: vi.fn(),
}));
export { hoisted };

vi.mock('@sentry/nextjs', () => ({ captureException: hoisted.captureException }));

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: hoisted.getSession,
    },
  },
}));

vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: hoisted.enforceRateLimit,
}));

vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock('@/lib/ai/policy-analyzer', () => ({
  analyzePolicyImages: hoisted.analyzePolicyImages,
  analyzePolicyText: hoisted.analyzePolicyText,
}));

vi.mock('@/lib/inngest/client', () => ({
  inngest: {
    send: hoisted.inngestSend,
  },
}));

vi.mock('@interdomestik/database', () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        upload: hoisted.upload,
      }),
    },
  }),
  db: {
    transaction: hoisted.transaction,
  },
  withTenantContext: hoisted.withTenantContext,
}));

export function policyRequest(
  file: File | null = new File(['policy'], 'policy.pdf', {
    type: 'application/pdf',
  })
) {
  const request = new Request('http://localhost/api/policies/analyze', {
    method: 'POST',
    headers: sameOriginWriteHeaders(MULTIPART),
  });
  const form = new FormData();
  if (file) form.set('file', file);
  vi.spyOn(request, 'formData').mockResolvedValue(form);
  return request;
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  hoisted.getSession.mockResolvedValue({
    user: { id: 'user-1', role: 'member', tenantId: 'tenant_mk' },
  });
  hoisted.enforceRateLimit.mockResolvedValue(null);
  hoisted.analyzePolicyImages.mockResolvedValue({ provider: 'Test' });
  hoisted.analyzePolicyText.mockResolvedValue({ provider: 'Test' });
  hoisted.inngestSend.mockResolvedValue({ ids: ['event-1'] });
  hoisted.upload.mockResolvedValue({ error: null });
  hoisted.returning.mockResolvedValue([{ id: 'policy-1' }]);
  hoisted.where.mockResolvedValue(undefined);
  hoisted.set.mockReturnValue({ where: hoisted.where });
  hoisted.update.mockReturnValue({ set: hoisted.set });
  hoisted.values.mockImplementation(() => ({
    returning: hoisted.returning,
  }));
  hoisted.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
    callback({
      insert: () => ({
        values: hoisted.values,
      }),
    })
  );
  hoisted.withTenantContext.mockImplementation(
    async (_context: unknown, callback: (tx: unknown) => unknown) =>
      callback({
        insert: () => ({
          values: hoisted.values,
        }),
        update: hoisted.update,
      })
  );

  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supabase.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  process.env.POLICY_ANALYSIS_TIMEOUT_MS = '';
});

afterEach(() => vi.restoreAllMocks());
