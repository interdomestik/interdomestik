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

it.each([0, 1, 2])('rechecks issuance after %i ms of redirect construction', async delay => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const OriginalURL = URL;
  let redirects = 0;
  vi.stubGlobal(
    'URL',
    class extends OriginalURL {
      constructor(input: string | URL, base?: string | URL) {
        super(input, base);
        if (typeof input === 'string' && input.endsWith('/reset-password')) {
          redirects += 1;
          if (redirects === 2) vi.advanceTimersByTime(delay);
        }
      }
    }
  );
  try {
    request.mockResolvedValue({ status: true });
    await expect(sendSponsorActivationInvite(inviteInput(1))).resolves.toBe('unsent');
    expect(redirects).toBe(2);
    expect(request).toHaveBeenCalledTimes(delay === 0 ? 1 : 0);
  } finally {
    vi.unstubAllGlobals();
  }
});
