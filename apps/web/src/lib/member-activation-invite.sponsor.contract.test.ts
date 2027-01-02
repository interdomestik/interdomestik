import { expect, it, vi } from 'vitest';
import { renderPasswordResetEmail } from '@interdomestik/domain-communications/auth-delivery';
import {
  activationInviteContract,
  callback,
  deliver,
  inviteInput,
  provider,
  release,
  request,
} from './member-activation-invite.sponsor.contract-test-support';
import { sendSponsorActivationInvite } from './member-activation-invite';

vi.mock('@interdomestik/domain-communications/auth-delivery', { spy: true });

activationInviteContract(sendSponsorActivationInvite);

const reserve = 100;

it('returns a proven retryable render failure with 60 seconds left', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(renderPasswordResetEmail).mockImplementationOnce(() => {
    throw new Error('Synthetic render exception');
  });
  request.mockImplementation(({ body }) => callback(body.redirectTo));

  await expect(sendSponsorActivationInvite(inviteInput(60_000))).resolves.toMatchObject({
    ok: false,
    code: 'render_failed',
    retryable: true,
  });
  expect(renderPasswordResetEmail).toHaveBeenCalledOnce();
  expect(deliver).not.toHaveBeenCalled();
  expect(provider).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain('synthetic');
});

it.each([reserve - 1, reserve])('refuses a reset with %i ms left before the limit', async left => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  request.mockResolvedValue({ status: true });

  await expect(sendSponsorActivationInvite(inviteInput(left))).resolves.toMatchObject({
    ok: false,
    code: 'transport_deadline_elapsed',
    deadlineCause: 'scope',
    retryable: false,
  });
  expect(request).not.toHaveBeenCalled();
});

it('returns the one-hour scope cutoff while the caller deadline is still live', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  request.mockReturnValue(new Promise<never>(() => {}));
  const onScopeExpiry = vi.fn();
  const result = sendSponsorActivationInvite({ ...inviteInput(3_600_001), onScopeExpiry });
  await vi.advanceTimersByTimeAsync(3_600_000);
  await expect(result).resolves.toBe('unsent');
  expect(onScopeExpiry).toHaveBeenCalledOnce();
  expect(deliver).not.toHaveBeenCalled();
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

function stallLegacyRedirect(stall: number) {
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
          if (redirects === 2) vi.advanceTimersByTime(stall);
        }
      }
    }
  );
  return () => redirects;
}

it('issues before the limit when the legacy helper spends the reserve building its redirect', async () => {
  const redirects = stallLegacyRedirect(reserve);
  const job = inviteInput(reserve + 1);
  try {
    let issuedAt: number | undefined;
    request.mockImplementation(() => {
      issuedAt = performance.now();
      return Promise.resolve({ status: true });
    });
    await expect(sendSponsorActivationInvite(job)).resolves.toBe('unsent');
    expect(redirects()).toBe(2);
    expect(request).toHaveBeenCalledOnce();
    expect(issuedAt).toBe(job.sendBy - 1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('issues after a stall beyond the reserve without delivering or exposing the token', async () => {
  const redirects = stallLegacyRedirect(reserve + 5);
  const job = inviteInput(reserve + 1);
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  const print = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    let issuedAt: number | undefined;
    request.mockImplementation(({ body }) => {
      issuedAt = performance.now();
      return callback(body.redirectTo);
    });
    const result = await sendSponsorActivationInvite(job);
    expect(redirects()).toBe(2);
    expect(issuedAt).toBe(job.sendBy + 4);
    expect(request).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(result).toBe('unsent');
    expect(deliver).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
    expect(
      JSON.stringify([result, log.mock.calls, warn.mock.calls, info.mock.calls, print.mock.calls])
    ).not.toContain('synthetic');
  } finally {
    vi.unstubAllGlobals();
  }
});
