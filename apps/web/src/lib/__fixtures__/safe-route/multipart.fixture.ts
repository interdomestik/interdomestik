import { defineRoute, routeReply } from '@/lib/safe-route';
import type { MultipartDefinition } from '@/lib/safe-route.multipart';
import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, vi } from 'vitest';

import { mocks, request } from './test-support';

const privacy = vi.hoisted(() => ({ requireMemberAcceptance: vi.fn() }));
vi.mock('@/lib/privacy/require-member-acceptance', () => privacy);
export const acceptance = privacy.requireMemberAcceptance;

export const preflight = vi.fn<MultipartDefinition<unknown>['preflight']>();
export const POST = defineRoute({
  name: 'fixtures.multipart',
  method: 'POST',
  mode: 'multipart',
  basis: { kind: 'officeOrSelf' },
  subject: { type: 'claim', from: 'query.claimId' },
  rateLimit: { limit: 4, windowSeconds: 30 },
  preflight,
  handler: (input, ctx) => mocks.body(input, ctx),
});

export function caller(role: string | null = 'staff', tenantId: string = STAFF_A.tenantId) {
  const user = { ...STAFF_A, tenantId, role, branchId: 'branch-a' };
  return {
    session: authorizedSession(user).session,
    authority: mintTestTenantAuthority(tenantId, {
      userId: user.id,
      role,
      branchId: user.branchId,
      purpose: 'session',
    }),
  };
}

beforeEach(() => {
  mocks.authorize.mockResolvedValue(caller());
  acceptance.mockReset().mockResolvedValue(null);
  preflight.mockReset().mockResolvedValue(true);
  mocks.body.mockResolvedValue(
    routeReply(200, {
      success: true,
      fileId: 'created',
      storagePath: 'fixture',
    })
  );
});

export const FILE_LIMIT = 4_194_304;
export const ENVELOPE_LIMIT = 4_259_840;
export const SEARCH = '?claimId=CLAIM_A';
export function form(
  fileFirst = true,
  file = new File(['%PDF-1.7'], 'test.pdf', { type: 'application/pdf' })
) {
  const data = new FormData();
  if (fileFirst) data.append('file', file);
  data.append('claimId', 'CLAIM_A');
  data.append('locale', 'sq');
  data.append('category', 'evidence');
  if (!fileFirst) data.append('file', file);
  return data;
}

export function post(data = form(), search = SEARCH) {
  return POST(request({ body: data, search, headers: { 'Content-Type': '' } }), {});
}

export function unread(search = SEARCH, headers: Record<string, string> = {}) {
  const pull = vi.fn(() => {
    throw new Error('unexpected body read');
  });
  const body = new ReadableStream<Uint8Array>({ pull }, { highWaterMark: 0 });
  const req = request({
    body,
    search,
    headers: { 'Content-Type': 'multipart/form-data; boundary=abc', ...headers },
  });
  return { pull, response: POST(req, {}) };
}
