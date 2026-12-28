import { MarkAccountTabSignedOut } from '@/components/auth/mark-account-tab-signed-out';
import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  admin,
  agent,
  announceMarker,
  fetchViewer,
  holdResponse,
  htmlResponse,
  manager,
  marker,
  member,
  openTab,
  otherMember,
  otherTenant,
  pageshow,
  replace,
  response,
  staff,
} from './account-tab-guard.test-support';

it.each([
  ['member A to B', member, otherMember],
  ['member to agent', member, agent],
  ['agent to staff', agent, staff],
  ['staff to admin', staff, admin],
  ['branch manager to member', manager, member],
  ['other tenant on the same host', member, otherTenant],
])('leaves on %s', async (_name, earlier, present) => {
  marker(earlier);
  const { client } = openTab(earlier);
  expect(screen.getByText('Synthetic case')).toBeVisible();
  expect(fetchViewer).not.toHaveBeenCalled();
  fetchViewer.mockResolvedValue(response(present));
  marker(present);
  await announceMarker();
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
  expect(client.getQueryData(['private'])).toBeUndefined();
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
  await announceMarker();
  expect(replace).toHaveBeenCalledOnce();
});

it('keeps the same person in two tabs without reloading or losing the open form', async () => {
  marker(member);
  const first = openTab();
  const input = screen.getByRole('textbox', { name: 'Draft' });
  fireEvent.change(input, { target: { value: 'Unsent text' } });
  const second = openTab();
  fetchViewer.mockResolvedValue(response(member));
  await announceMarker();
  expect(first.getAllByRole('textbox')[0]).toBe(input);
  expect(input).toHaveValue('Unsent text');
  expect(second.client.getQueryData(['private'])).toBe('Synthetic case');
  expect(replace).not.toHaveBeenCalled();
});

it('keeps a late A page hidden after B closes and never overwrites B', async () => {
  marker(otherMember);
  const settle = holdResponse();
  openTab();
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBe(accountTabViewer(otherMember));
  await settle(response(otherMember));
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
  expect(screen.queryByText('Synthetic case')).not.toBeInTheDocument();
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBe(accountTabViewer(otherMember));
});

it('rechecks when a newer marker arrives before a pending old answer', async () => {
  const settleOld = holdResponse();
  openTab();
  marker(otherMember);
  fetchViewer.mockResolvedValue(response(otherMember));
  await settleOld(response(member));
  expect(fetchViewer).toHaveBeenCalledTimes(2);
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBe(accountTabViewer(otherMember));
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
});

it.each(['admin', 'admin/account'])(
  'leaves a refused-wrapper branch manager A for branch manager B from /%s',
  async path => {
    const definedManager = { ...manager, id: 'manager-b' };
    vi.stubGlobal('location', { hash: '', href: `http://localhost/sq/${path}`, replace });
    marker(manager);
    openTab(manager);
    fetchViewer.mockResolvedValueOnce(htmlResponse('', 403));
    await act(() => Promise.resolve(fireEvent.focus(window)));
    expect(screen.getByText('Synthetic case')).toBeVisible();
    expect(replace).not.toHaveBeenCalled();

    marker(definedManager);
    fetchViewer.mockResolvedValueOnce(response(definedManager));
    await announceMarker();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
  }
);

it('replaces a searched-name address with the clean landing', async () => {
  marker(member);
  openTab();
  fetchViewer.mockResolvedValue(response(otherMember));
  marker(otherMember);
  await announceMarker();
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
});

it('hides Back from the back cache until a fresh answer', async () => {
  marker(member);
  openTab();
  const settle = holdResponse();
  await pageshow(true);
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
  await settle(response(otherMember));
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
});

it('writes an end mark on login and ends an older tab after sign-out only', async () => {
  marker(member);
  openTab();
  render(<MarkAccountTabSignedOut />);
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toMatch(/^out:/);
  fetchViewer.mockResolvedValue(htmlResponse('<div data-viewer=""></div>'));
  await announceMarker();
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/login');
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
});

it('does not show a late A page after sign-out with an absent marker', async () => {
  const settle = holdResponse();
  openTab();
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBeNull();
  await settle(htmlResponse('<div data-viewer=""></div>'));
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/login');
  expect(screen.queryByText('Synthetic case')).not.toBeInTheDocument();
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBeNull();
});

it('discards a late signed-in answer when another tab signs out during an absent-marker check', async () => {
  const settleOld = holdResponse();
  openTab();
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBeNull();
  render(<MarkAccountTabSignedOut />);
  const endMark = window.localStorage.getItem(ACCOUNT_TAB_MARKER);
  fetchViewer.mockResolvedValueOnce(htmlResponse('<div data-viewer=""></div>'));

  // The new marker is already visible to this document before its storage event is delivered.
  await settleOld(response(member));

  expect(fetchViewer).toHaveBeenCalledTimes(2);
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/login');
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBe(endMark);
  expect(screen.queryByText('Synthetic case')).not.toBeInTheDocument();
});

it('writes a different end mark on two consecutive login mounts', () => {
  render(<MarkAccountTabSignedOut />).unmount();
  const first = window.localStorage.getItem(ACCOUNT_TAB_MARKER);
  render(<MarkAccountTabSignedOut />);
  const second = window.localStorage.getItem(ACCOUNT_TAB_MARKER);
  expect(first).toMatch(/^out:[a-f0-9-]{36}$/);
  expect(second).toMatch(/^out:[a-f0-9-]{36}$/);
  expect(second).not.toBe(first);
});

it.each([true, false])('leaves on an opaque redirect (confirmed: %s)', async confirmed => {
  if (confirmed) marker(member);
  const redirected = Response.error();
  vi.spyOn(redirected, 'type', 'get').mockReturnValue('opaqueredirect');
  fetchViewer.mockResolvedValue(redirected);
  openTab();
  await act(() => Promise.resolve(fireEvent.focus(window)));

  expect(fetchViewer).toHaveBeenCalledExactlyOnceWith('/account-tab', {
    cache: 'no-store',
    redirect: 'manual',
    signal: expect.any(AbortSignal),
  });
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/login');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

it.each([
  ['missing viewer', htmlResponse('<div></div>')],
  ['duplicate viewers', htmlResponse('<div data-viewer=""></div><div data-viewer=""></div>')],
  ['malformed viewer', htmlResponse('<div data-viewer="unknown"></div>')],
  ['JSON', Response.json({ viewer: '' })],
  ['bare 401', htmlResponse('', 401)],
])('offers retry on a pending page with %s', async (_name, result) => {
  fetchViewer.mockResolvedValueOnce(result);
  openTab();
  expect(await screen.findByRole('button', { name: 'tryAgain' })).toBeVisible();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(replace).not.toHaveBeenCalled();
});

function blockStorage() {
  for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
    vi.spyOn(window.localStorage, method).mockImplementation(() => {
      throw new DOMException('Storage blocked', 'SecurityError');
    });
  }
}

it('checks back cache ten seconds after the last check with storage blocked', async () => {
  blockStorage();
  const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
  fetchViewer.mockResolvedValue(response(member));
  openTab();
  const input = await screen.findByRole('textbox');
  fireEvent.change(input, { target: { value: 'Unsent text' } });
  now.mockReturnValue(11_000);
  const settle = holdResponse();
  await pageshow(false);
  expect(fetchViewer).toHaveBeenCalledOnce();
  await pageshow(true);
  expect(fetchViewer).toHaveBeenCalledTimes(2);
  expect(input).not.toBeVisible();
  await settle(response(member));
  expect(input).toBeVisible();
  expect(input).toHaveValue('Unsent text');
  expect(replace).not.toHaveBeenCalled();
});

it('uses visible and focus checks with storage blocked and throttles them together', async () => {
  blockStorage();
  const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fetchViewer.mockResolvedValue(response(member));
  openTab();
  await screen.findByText('Synthetic case');
  await act(() => Promise.resolve(fireEvent.focus(window)));
  expect(fetchViewer).toHaveBeenCalledOnce();
  now.mockReturnValue(31_000);
  await act(() => Promise.resolve(fireEvent(document, new Event('visibilitychange'))));
  expect(fetchViewer).toHaveBeenCalledOnce();
  visibility.mockReturnValue('visible');
  await act(() => Promise.resolve(fireEvent(document, new Event('visibilitychange'))));
  expect(fetchViewer).toHaveBeenCalledTimes(2);
  await act(() => Promise.resolve(fireEvent.focus(window)));
  expect(fetchViewer).toHaveBeenCalledTimes(2);
  now.mockReturnValue(61_000);
  fetchViewer.mockResolvedValue(response(otherMember));
  await act(() => Promise.resolve(fireEvent.focus(window)));
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
});

it('keeps an unconfirmed tab hidden on endpoint failure and offers retry', async () => {
  fetchViewer.mockRejectedValue(new TypeError('Offline'));
  openTab();
  const button = await screen.findByRole('button', { name: 'tryAgain' });
  const concealed = screen.getByText('Synthetic case');
  expect(concealed).not.toBeVisible();
  expect(replace).not.toHaveBeenCalled();
  fetchViewer.mockResolvedValue(response(member));
  fireEvent.click(button);
  await waitFor(() => expect(concealed).toBeVisible());
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBe(accountTabViewer(member));
});

it.each([201, 403, 429, 503])('keeps a confirmed open form on HTTP %s', async status => {
  marker(member);
  openTab();
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'Unsent text' } });
  fetchViewer.mockResolvedValue(
    htmlResponse(`<div data-viewer="${accountTabViewer(otherMember)}"></div>`, status)
  );
  await act(() => Promise.resolve(fireEvent.focus(window)));
  expect(input).toBeVisible();
  expect(input).toHaveValue('Unsent text');
  expect(replace).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'tryAgain' })).not.toBeInTheDocument();
  fireEvent(window, new Event('online'));
  expect(fetchViewer).toHaveBeenCalledOnce();
});

it.each([true, false])('conceals after a failed check (restored: %s)', async restored => {
  marker(member);
  openTab();
  fetchViewer.mockResolvedValueOnce(htmlResponse('', 503));
  await act(() => Promise.resolve(fireEvent.focus(window)));
  const finishCheck = holdResponse();
  if (restored) await pageshow(true);
  else {
    marker(otherMember);
    await announceMarker();
  }
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
  await finishCheck(response(otherMember));
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
});
