import { expect, it, vi } from 'vitest';
import {
  activationInviteContract,
  inviteInput,
  request,
} from './member-activation-invite.sponsor.contract-test-support';
import { sendSponsorActivationInvite } from './member-activation-invite';

activationInviteContract(sendSponsorActivationInvite);

const reserve = 100;

it.each([reserve - 1, reserve])('refuses a reset with %i ms left before the limit', async left => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  request.mockResolvedValue({ status: true });

  await expect(sendSponsorActivationInvite(inviteInput(left))).resolves.toMatchObject({
    ok: false,
    code: 'transport_deadline_elapsed',
    retryable: false,
  });
  expect(request).not.toHaveBeenCalled();
});

it('checks the remaining time after its own redirect preparation', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const job = inviteInput(reserve + 1);
  vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(1);
  await expect(sendSponsorActivationInvite(job)).resolves.toMatchObject({
    code: 'transport_deadline_elapsed',
  });
  expect(request).not.toHaveBeenCalled();
});

it('issues before the limit when the legacy helper spends the reserve building its redirect', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const job = inviteInput(reserve + 1);
  const OriginalURL = URL;
  let redirects = 0;
  vi.stubGlobal(
    'URL',
    class extends OriginalURL {
      constructor(input: string | URL, base?: string | URL) {
        super(input, base);
        if (typeof input === 'string' && input.endsWith('/reset-password')) {
          redirects += 1;
          if (redirects === 2) vi.advanceTimersByTime(reserve);
        }
      }
    }
  );
  try {
    let issuedAt: number | undefined;
    request.mockImplementation(() => {
      issuedAt = performance.now();
      return Promise.resolve({ status: true });
    });
    await expect(sendSponsorActivationInvite(job)).resolves.toBe('unsent');
    expect(redirects).toBe(2);
    expect(request).toHaveBeenCalledOnce();
    expect(issuedAt).toBe(job.sendBy - 1);
  } finally {
    vi.unstubAllGlobals();
  }
});
