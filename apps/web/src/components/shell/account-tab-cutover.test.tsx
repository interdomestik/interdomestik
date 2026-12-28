import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { signOutAndRedirectToLogin } from '@/lib/auth/logout';
import { screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  announceMarker,
  fetchViewer,
  marker,
  member,
  openTab,
  replace,
} from './account-tab-guard.test-support';

it('leaves a confirmed country-host tab on the other tab’s sign-out before a login mount', async () => {
  marker(member);
  openTab();
  expect(screen.getByText('Synthetic case')).toBeVisible();
  const redirect = Response.error();
  vi.spyOn(redirect, 'type', 'get').mockReturnValue('opaqueredirect');
  fetchViewer.mockResolvedValue(redirect);

  const sourceRedirect = vi.fn();
  await signOutAndRedirectToLogin({
    locale: 'sq',
    signOut: vi.fn().mockResolvedValue(undefined),
    replaceLocation: sourceRedirect,
  });

  expect(sourceRedirect).toHaveBeenCalledExactlyOnceWith('/sq/login');
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toMatch(/^out:/);
  await announceMarker();
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/login');
});
