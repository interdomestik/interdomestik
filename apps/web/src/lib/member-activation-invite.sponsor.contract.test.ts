import { expect, it, vi } from 'vitest';
import {
  activationInviteContract,
  inviteInput,
  request,
} from './member-activation-invite.sponsor.contract-test-support';
import { sendSponsorActivationInvite } from './member-activation-invite';

activationInviteContract(sendSponsorActivationInvite);

it('makes zero reset calls when the deadline passes before invocation', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const job = inviteInput(1);
  vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(1);
  request.mockResolvedValue({ status: true });

  await expect(sendSponsorActivationInvite(job)).resolves.toBe('unsent');
  expect(request).not.toHaveBeenCalled();
});
