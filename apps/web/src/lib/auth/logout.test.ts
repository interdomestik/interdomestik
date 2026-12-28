import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { redirectToLocalizedLogin, signOutAndRedirectToLogin } from './logout';

describe('redirectToLocalizedLogin', () => {
  it('replaces browser location with the localized login route', () => {
    const replace = vi.fn();

    redirectToLocalizedLogin('sq', replace);

    expect(replace).toHaveBeenCalledWith('/sq/login');
  });

  it('falls back to the default locale login for unsupported locales', () => {
    const replace = vi.fn();

    redirectToLocalizedLogin('hr', replace);

    expect(replace).toHaveBeenCalledWith('/sq/login');
  });
});

describe('signOutAndRedirectToLogin', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('writes the original-origin end mark after sign-out and before redirect', async () => {
    const signOut = vi.fn(() =>
      Promise.resolve().then(() => {
        expect(localStorage.getItem(ACCOUNT_TAB_MARKER)).toBeNull();
      })
    );
    const replace = vi.fn(() => {
      expect(localStorage.getItem(ACCOUNT_TAB_MARKER)).toMatch(/^out:[a-f0-9-]{36}$/);
    });

    await signOutAndRedirectToLogin({ locale: 'mk', signOut, replaceLocation: replace });

    expect(replace).toHaveBeenCalledExactlyOnceWith('/mk/login');
  });

  it('still signs out and redirects when writing the end mark throws', async () => {
    const write = vi.spyOn(window.localStorage, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage blocked', 'SecurityError');
    });
    const signOut = vi.fn().mockResolvedValue(undefined);
    const replace = vi.fn();

    await signOutAndRedirectToLogin({ locale: 'mk', signOut, replaceLocation: replace });

    expect(signOut).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/mk/login');
  });

  it('writes a fresh end mark on two consecutive sign-outs', async () => {
    const options = {
      locale: 'mk',
      signOut: vi.fn().mockResolvedValue(undefined),
      replaceLocation: vi.fn(),
    };
    await signOutAndRedirectToLogin(options);
    const first = localStorage.getItem(ACCOUNT_TAB_MARKER);
    await signOutAndRedirectToLogin(options);
    const second = localStorage.getItem(ACCOUNT_TAB_MARKER);

    expect(first).toMatch(/^out:[a-f0-9-]{36}$/);
    expect(second).toMatch(/^out:[a-f0-9-]{36}$/);
    expect(second).not.toBe(first);
  });

  it('redirects after sign-out succeeds', async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    const replace = vi.fn();

    await signOutAndRedirectToLogin({ locale: 'mk', signOut, replaceLocation: replace });

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('/mk/login');
  });

  it('redirects after an abort-like sign-out fetch failure', async () => {
    const signOut = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const replace = vi.fn();

    await signOutAndRedirectToLogin({ locale: 'mk', signOut, replaceLocation: replace });

    expect(replace).toHaveBeenCalledWith('/mk/login');
  });

  it('rethrows unexpected sign-out failures', async () => {
    const signOut = vi.fn().mockRejectedValue(new Error('server exploded'));
    const replace = vi.fn();

    await expect(
      signOutAndRedirectToLogin({ locale: 'mk', signOut, replaceLocation: replace })
    ).rejects.toThrow('server exploded');
    expect(replace).not.toHaveBeenCalled();
  });
});
