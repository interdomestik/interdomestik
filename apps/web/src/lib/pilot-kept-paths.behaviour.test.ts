// @vitest-environment node
import '@/test/member-acceptance.test-support';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// WP-10 line 7, the behaviour: with both pilot switches closed, each path that must keep working
// runs through its real entry and reaches the work behind it. The one switch reader underneath all
// admissions is replaced by a closed one that records who asks. The database, the identity library
// and the mail are replaced at the point where the entry hands over to them.
const mocks = vi.hoisted(() => ({
  asked: [] as string[],
  authGet: vi.fn(),
  authPost: vi.fn(),
  getSession: vi.fn(),
  optOut: vi.fn(),
  publicClaim: vi.fn(),
  readPack: vi.fn(),
  sendMessage: vi.fn(),
  sharePack: vi.fn(),
  submitClaim: vi.fn(),
}));

vi.mock('@interdomestik/database/pilot-switch', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/database/pilot-switch')>();
  return {
    ...actual,
    readPilotSwitch: (_tx: unknown, _tenantId: string, key: string) => {
      mocks.asked.push(key);
      return Promise.resolve({ state: 'closed', revision: 1, wellFormed: true });
    },
    assertNewSalesOpen: () => {
      mocks.asked.push('new_sales');
      return Promise.reject(new actual.SalesClosedError());
    },
  };
});
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, work: (tx: unknown) => unknown) =>
    Promise.resolve(work({})),
}));
vi.mock('@interdomestik/database', async importOriginal => {
  const { mintTestTenantAuthority } =
    await import('@interdomestik/database/testing/tenant-authority');
  return {
    ...(await importOriginal<typeof import('@interdomestik/database')>()),
    appendAnonymousTenantAuditEvent: vi.fn(),
    authorizePublicSiteTenant: (tenantId: string) =>
      Promise.resolve(mintTestTenantAuthority(tenantId)),
  };
});
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: vi.fn(),
}));
vi.mock('better-auth/next-js', () => ({
  toNextJsHandler: () => ({ GET: mocks.authGet, POST: mocks.authPost }),
}));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/lib/auth/tenant-lookup', () => ({
  lookupUserTenantByEmail: () => Promise.resolve('tenant_ks'),
}));
vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: () => Promise.resolve(null),
  enforceRateLimitForAction: () => Promise.resolve({ limited: false }),
}));
vi.mock('@/lib/commercial-action-idempotency', () => ({
  runCommercialActionWithIdempotency: ({ execute }: { execute: () => unknown }) => execute(),
}));
vi.mock('@interdomestik/domain-claims/claims/submit', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-claims/claims/submit')>()),
  submitClaimCore: mocks.submitClaim,
}));
vi.mock('@/actions/messages/send.core', () => ({ sendMessageDbCore: mocks.sendMessage }));
vi.mock('@interdomestik/domain-membership-billing/sponsors/opt-out', () => ({
  optOutByToken: mocks.optOut,
}));
vi.mock('@/features/claims/tracking/server/getPublicClaimStatus', () => ({
  getPublicClaimStatus: mocks.publicClaim,
}));
// Only the words and the picture of the found claim; they resolve in the Next build, not here.
vi.mock('next-intl', () => ({ NextIntlClientProvider: () => null }));
vi.mock('@/i18n/messages', () => ({ loadMessagesForNamespaces: () => Promise.resolve({}) }));
vi.mock('@/features/claims/tracking/components/PublicTrackingCard', () => ({
  PublicTrackingCard: () => null,
}));
vi.mock('@/features/share-pack/share-pack.service', () => ({
  createSharePack: mocks.sharePack,
  getSharePack: mocks.readPack,
  logAuditEvent: vi.fn(),
}));

import { NextIntlClientProvider } from 'next-intl';
import { sameOriginWriteHeaders } from '@/test/session-write.test-support';

const origin = 'https://ida.interdomestik.com';
const host = new URL(origin).host;
const credentials = { email: 'member@example.test', password: 'synthetic-password-1!' };

function authPost(path: string, body: Record<string, unknown>) {
  return new Request(`${origin}/api/auth/${path}`, {
    method: 'POST',
    headers: { host, origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
const signedInAs = (role: string) =>
  mocks.getSession.mockResolvedValue({
    user: { id: `synthetic-${role}`, role, tenantId: 'tenant_ks', branchId: 'branch-ks' },
    session: {},
  });
const authRoute = () => import('@/app/api/auth/[...all]/route');

type KeptPath = {
  name: string;
  run: () => Promise<unknown>;
  reached: ReturnType<typeof vi.fn>;
  /** The full answer of a path that worked, never a refusal after the work was reached. */
  works: (answer: unknown) => Promise<void> | void;
};
const answersReached = async (answer: unknown) => {
  // The identity library's own answer comes back, not a refusal in its shape.
  expect((answer as Response).status).toBe(200);
  expect(await (answer as Response).text()).toBe('reached');
};
const answers = (body: Record<string, unknown>) => async (answer: unknown) => {
  expect((answer as Response).status).toBe(200);
  expect(await (answer as Response).json()).toMatchObject(body);
};
const succeeds = (answer: unknown) => expect(answer).toMatchObject({ success: true });
const keptPaths: KeptPath[] = [
  {
    name: 'password sign-in',
    reached: mocks.authPost,
    works: answersReached,
    run: async () => (await authRoute()).POST(authPost('sign-in/email', credentials)),
  },
  {
    name: 'the request of a reset or activation link',
    reached: mocks.authPost,
    works: answersReached,
    run: async () =>
      (await authRoute()).POST(
        authPost('request-password-reset', {
          email: credentials.email,
          redirectTo: `${origin}/mk/reset-password`,
        })
      ),
  },
  {
    name: 'the opened reset or activation link',
    reached: mocks.authGet,
    works: answersReached,
    run: async () =>
      (await authRoute()).GET(
        new Request(`${origin}/api/auth/reset-password/synthetic-token`, { headers: { host } })
      ),
  },
  {
    name: 'the new password of a reset or activation',
    reached: mocks.authPost,
    works: answersReached,
    run: async () =>
      (await authRoute()).POST(
        authPost('reset-password', { token: 'synthetic-token', newPassword: credentials.password })
      ),
  },
  {
    name: 'a claim of a member',
    reached: mocks.submitClaim,
    works: succeeds,
    run: async () => {
      signedInAs('member');
      const { submitClaim } = await import('@/actions/claims.core');
      return submitClaim({ category: 'property' } as Parameters<typeof submitClaim>[0]);
    },
  },
  {
    name: 'a reply of staff',
    reached: mocks.sendMessage,
    works: succeeds,
    run: async () => {
      signedInAs('staff');
      return (await import('@/actions/messages.core')).sendMessage('case-1', 'Synthetic reply');
    },
  },
  {
    name: 'the roster opt-out link',
    reached: mocks.optOut,
    works: answers({ ok: true }),
    run: async () =>
      (await import('@/app/api/public/sponsor-opt-out/route')).POST(
        new Request(`${origin}/api/public/sponsor-opt-out`, {
          method: 'POST',
          body: JSON.stringify({ token: 'a'.repeat(43) }),
        })
      ),
  },
  {
    name: 'the tracking link of a claim',
    reached: mocks.publicClaim,
    // An invalid link gives a plain block instead of the page with the claim.
    works: page => expect((page as { type: unknown }).type).toBe(NextIntlClientProvider),
    run: async () =>
      (await import('@/app/track/[token]/page')).default({
        params: Promise.resolve({ token: 'synthetic-token' }),
        searchParams: Promise.resolve({ lang: 'mk' }),
      }),
  },
  {
    name: 'a new share pack',
    reached: mocks.sharePack,
    works: answers({ packId: 'pack-1', token: 'synthetic-token' }),
    run: async () => {
      signedInAs('member');
      return (await import('@/app/api/share-pack/route')).POST(
        new Request('http://localhost:3000/api/share-pack', {
          method: 'POST',
          headers: sameOriginWriteHeaders('application/json'),
          body: JSON.stringify({ documentIds: ['document-1'] }),
        })
      );
    },
  },
  {
    name: 'an opened share pack',
    reached: mocks.readPack,
    works: answers({ packId: 'pack-1', documents: [{ id: 'document-1' }] }),
    run: async () =>
      (await import('@/app/api/share-pack/route')).GET(
        new Request(`${origin}/api/share-pack?token=synthetic-token`)
      ),
  },
];

describe('service paths while both pilot switches are closed', () => {
  beforeAll(() => {
    vi.stubEnv('INTERDOMESTIK_PRODUCTION', '1');
    vi.stubEnv('DEFAULT_PUBLIC_TENANT_ID', 'tenant_ks');
    vi.stubEnv('INTERDOMESTIK_BUILD_COPYRIGHT_YEAR', '2037');
  });
  afterAll(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.asked.length = 0;
    mocks.authGet.mockImplementation(() => Promise.resolve(new Response('reached')));
    mocks.authPost.mockImplementation(() => Promise.resolve(new Response('reached')));
    mocks.submitClaim.mockResolvedValue({
      success: true,
      claimId: 'case-1',
      claimNumber: 'KS-1',
      deliveryIds: [],
    });
    mocks.sendMessage.mockResolvedValue({ success: true, message: {}, deliveryIds: [] });
    mocks.optOut.mockResolvedValue({ ok: true });
    mocks.publicClaim.mockResolvedValue({ claimId: 'case-1', status: 'submitted' });
    mocks.readPack.mockResolvedValue({
      pack: { id: 'pack-1', expiresAt: new Date('2037-01-01T00:00:00Z') },
      docs: [{ id: 'document-1' }],
      tenantId: 'tenant_ks',
      authority: {},
    });
    mocks.sharePack.mockResolvedValue({
      packId: 'pack-1',
      token: 'synthetic-token',
      expiresAt: new Date('2037-01-01T00:00:00Z'),
    });
  });

  // The control: the same harness closes the one identity path that must be closed.
  it('refuses a public sign-up, which asks the switch', async () => {
    const onboarding = { tenant: 'tenant_ks', mode: 'deferred' };
    const body = { ...credentials, name: 'Synthetic Member', onboarding };
    const response = await (await authRoute()).POST(authPost('sign-up/email', body));
    expect(response.status).toBe(401);
    expect(mocks.asked).toEqual(['public_intake']);
    expect(mocks.authPost).not.toHaveBeenCalled();
  }, 60_000);

  it.each(keptPaths)(
    'reaches $name without asking a switch',
    async ({ run, reached, works }) => {
      const answer = await run();
      expect(reached).toHaveBeenCalledTimes(1);
      expect(mocks.asked).toEqual([]);
      await works(answer);
    },
    60_000
  );
});
