import { ClearAccountTabMarker } from '@/components/auth/clear-account-tab-marker';
import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AccountTabGuard } from './account-tab-guard';

const fetchViewer = vi.fn();
const replace = vi.fn();
const member = { tenantId: 'fixture-ks', id: 'person-a', role: 'member' };
const otherMember = { ...member, id: 'person-b' };
const agent = { ...member, role: 'agent' };
const staff = { ...member, role: 'staff' };
const admin = { ...member, role: 'admin' };
const manager = { ...member, role: 'branch_manager' };
const otherTenant = { ...member, tenantId: 'fixture-mk' };

beforeEach(() => {
  fetchViewer.mockReset();
  replace.mockReset();
  vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-account-tab-key');
  vi.stubGlobal('fetch', fetchViewer);
  vi.stubGlobal('location', {
    replace,
    href: 'http://localhost/sq/member?search=Synthetic+Person',
    hash: '',
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-account-tab-leaving');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function response(person: typeof member) {
  return Response.json({ viewer: accountTabViewer(person) });
}

function marker(person: typeof member | null) {
  if (person) window.localStorage.setItem(ACCOUNT_TAB_MARKER, accountTabViewer(person));
  else window.localStorage.removeItem(ACCOUNT_TAB_MARKER);
}

function openTab(person = member) {
  const client = new QueryClient();
  client.setQueryData(['private'], 'Synthetic case');
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <AccountTabGuard viewer={accountTabViewer(person)} landing="/sq">
          <p>Synthetic case</p>
          <input aria-label="Draft" />
        </AccountTabGuard>
      </QueryClientProvider>
    ),
  };
}

async function announceMarker() {
  await act(async () => {
    fireEvent(window, new StorageEvent('storage', { key: ACCOUNT_TAB_MARKER }));
  });
}

async function pageshow(persisted: boolean) {
  await act(async () => {
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted }));
  });
}

function holdResponse() {
  let resolve!: (value: Response) => void;
  fetchViewer.mockReturnValueOnce(new Promise<Response>(done => (resolve = done)));
  return (value: Response) => act(async () => resolve(value));
}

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

it('clears the marker on login and ends an older tab after sign-out only', async () => {
  marker(member);
  openTab();
  render(<ClearAccountTabMarker />);
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBeNull();
  fetchViewer.mockResolvedValue(new Response(null, { status: 401 }));
  await announceMarker();
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/login');
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
});

it('does not show a late A page after sign-out with an absent marker', async () => {
  const settle = holdResponse();
  openTab();
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBeNull();
  await settle(new Response(null, { status: 401 }));
  expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/login');
  expect(screen.queryByText('Synthetic case')).not.toBeInTheDocument();
  expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBeNull();
});

function blockStorage() {
  for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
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
  await act(async () => fireEvent.focus(window));
  expect(fetchViewer).toHaveBeenCalledOnce();
  now.mockReturnValue(31_000);
  await act(async () => fireEvent(document, new Event('visibilitychange')));
  expect(fetchViewer).toHaveBeenCalledOnce();
  visibility.mockReturnValue('visible');
  await act(async () => fireEvent(document, new Event('visibilitychange')));
  expect(fetchViewer).toHaveBeenCalledTimes(2);
  await act(async () => fireEvent.focus(window));
  expect(fetchViewer).toHaveBeenCalledTimes(2);
  now.mockReturnValue(61_000);
  fetchViewer.mockResolvedValue(response(otherMember));
  await act(async () => fireEvent.focus(window));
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
    Response.json({ viewer: accountTabViewer(otherMember) }, { status })
  );
  await act(async () => fireEvent.focus(window));
  expect(input).toBeVisible();
  expect(input).toHaveValue('Unsent text');
  expect(replace).not.toHaveBeenCalled();
});
