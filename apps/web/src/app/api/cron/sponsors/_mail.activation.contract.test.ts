import {
  account,
  activationInviteContract,
  deliver,
  inviteInput,
  request,
} from '@/lib/member-activation-invite.sponsor.contract-test-support';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { isEmailSuppressed } from '@interdomestik/domain-communications/email';
import { beforeEach, expect, it, vi } from 'vitest';
import { sponsorMailDeps } from './_mail';

vi.mock('@interdomestik/domain-membership-billing/sponsors/roster-crypto', () => ({
  readSponsorRosterSecret: () => 'synthetic-fixture-secret',
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/sponsor-jobs', () => ({
  sponsorCredentialCheck: () => vi.fn(),
}));

const adapter = sponsorMailDeps(account.tenantId, mintTestTenantAuthority(account.tenantId));
if (!adapter) throw new Error('Expected sponsor mail adapter');

beforeEach(() => {
  vi.mocked(isEmailSuppressed).mockReturnValue(false);
});
activationInviteContract(adapter.sendActivation);

it('returns unsent when the reset request rejects before any callback', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  request.mockRejectedValueOnce(new Error('Synthetic reset request failure'));
  await expect(adapter.sendActivation(inviteInput())).resolves.toBe('unsent');
  expect(request).toHaveBeenCalledOnce();
  expect(deliver).not.toHaveBeenCalled();
});
