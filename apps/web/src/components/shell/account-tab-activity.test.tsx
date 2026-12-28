import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Activity, useLayoutEffect, type ComponentProps, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { AccountTabGuard } from './account-tab-guard';
import styles from './account-tab-guard.module.css';
import {
  fetchViewer,
  holdResponse,
  htmlResponse,
  marker,
  member,
  otherMember,
  pageshow,
  replace,
  response,
} from './account-tab-guard.test-support';

type Mode = ComponentProps<typeof Activity>['mode'];

function openActivity(probe: () => void) {
  const client = new QueryClient();
  function BeforePaint() {
    useLayoutEffect(() => queueMicrotask(probe), []);
    return null;
  }

  function tree(mode: Mode) {
    return (
      <QueryClientProvider client={client}>
        <Activity mode={mode}>
          <AccountTabGuard viewer={accountTabViewer(member)} landing="/sq">
            <p>Synthetic case</p>
            <input aria-label="Draft" />
          </AccountTabGuard>
          <BeforePaint />
        </Activity>
      </QueryClientProvider>
    );
  }

  const tab = render(tree('visible'));
  return (mode: Mode) => tab.rerender(tree(mode));
}

it.each([
  ['another viewer', false, false],
  ['a sign-out', true, false],
  ['another viewer while restoring', false, true],
] as const)('conceals the first return commit after %s', async (_name, signedOut, restoring) => {
  marker(member);
  const beforePaint = vi.fn(() => {
    const title = screen.getByText('Synthetic case');
    return Boolean(title.closest('[hidden][inert]'));
  });
  const setMode = openActivity(beforePaint);
  expect(screen.getByText('Synthetic case')).toBeVisible();
  await waitFor(() => expect(beforePaint).toHaveReturnedWith(false));
  beforePaint.mockClear();

  if (restoring) {
    holdResponse();
    await pageshow(true);
    expect(screen.getByText('Synthetic case')).not.toBeVisible();
  }
  setMode('hidden');
  if (signedOut) {
    localStorage.setItem(ACCOUNT_TAB_MARKER, 'out:12345678-1234-1234-1234-123456789abc');
  } else {
    marker(otherMember);
  }
  const settle = holdResponse();
  setMode('visible');

  await waitFor(() => expect(beforePaint).toHaveReturnedWith(true));
  expect(screen.getByText('Synthetic case')).not.toBeVisible();
  expect(fetchViewer).toHaveBeenCalledTimes(restoring ? 2 : 1);
  expect(replace).not.toHaveBeenCalled();
  await settle(signedOut ? htmlResponse('<div data-viewer=""></div>') : response(otherMember));
  expect(replace).toHaveBeenCalledExactlyOnceWith(signedOut ? '/sq/login' : '/sq/dashboard');
});

it('reveals the equal viewer on return and keeps the open draft', async () => {
  marker(member);
  const beforePaint = vi.fn(() => screen.queryByRole('textbox', { name: 'Draft' }));
  const setMode = openActivity(beforePaint);
  const draft = screen.getByRole('textbox', { name: 'Draft' });
  fireEvent.change(draft, { target: { value: 'Unsent text' } });
  await waitFor(() => expect(beforePaint).toHaveReturnedWith(draft));
  beforePaint.mockClear();

  setMode('hidden');
  expect(draft).not.toBeVisible();
  setMode('visible');

  await waitFor(() => expect(beforePaint).toHaveReturnedWith(draft));
  expect(draft).toBeVisible();
  expect(draft).toHaveValue('Unsent text');
  expect(fetchViewer).not.toHaveBeenCalled();
});

function withRealGuardCss(assert: (append: (element: HTMLElement) => HTMLElement) => void) {
  const elements: HTMLElement[] = [];
  function append(element: HTMLElement) {
    elements.push(element);
    return document.body.appendChild(element);
  }
  const style = document.createElement('style');
  style.textContent = readFileSync(
    join(__dirname, 'account-tab-guard.module.css'),
    'utf8'
  ).replaceAll('.concealed', `.${styles.concealed}`);
  document.head.appendChild(style);
  try {
    assert(append);
  } finally {
    style.remove();
    elements.forEach(element => element.remove());
  }
}

function guardedPane(mode: Mode, label: ReactNode) {
  return (
    <Activity mode={mode}>
      <AccountTabGuard viewer={accountTabViewer(member)} landing="/sq">
        {label}
      </AccountTabGuard>
    </Activity>
  );
}

it('stops concealing the public page and body portals when Activity hides the guard', () => {
  fetchViewer.mockImplementation(() => new Promise<Response>(() => {}));
  const client = new QueryClient();
  const tree = (mode: Mode) => (
    <QueryClientProvider client={client}>{guardedPane(mode, 'Member page')}</QueryClientProvider>
  );
  withRealGuardCss(append => {
    const publicPage = append(document.createElement('main'));
    const dialog = append(document.createElement('dialog'));
    dialog.setAttribute('open', '');
    const { rerender } = render(tree('visible'));
    expect(getComputedStyle(publicPage).display).toBe('none');
    expect(getComputedStyle(dialog).display).toBe('none');

    rerender(tree('hidden'));

    expect(getComputedStyle(publicPage).display).toBe('block');
    expect(getComputedStyle(dialog).display).toBe('block');
    expect(document.body).not.toHaveAttribute('data-account-tab-concealed');
    expect(screen.getByText('Member page')).toBeInTheDocument();
  });
});

it('keeps body portals concealed until the last active concealed guard is hidden', () => {
  fetchViewer.mockImplementation(() => new Promise<Response>(() => {}));
  const client = new QueryClient();
  const tree = (first: Mode, second: Mode) => (
    <QueryClientProvider client={client}>
      {guardedPane(first, 'First')}
      {guardedPane(second, 'Second')}
    </QueryClientProvider>
  );
  withRealGuardCss(append => {
    const menu = append(document.createElement('div'));
    menu.setAttribute('role', 'menu');
    const { rerender } = render(tree('visible', 'visible'));
    expect(getComputedStyle(menu).display).toBe('none');

    rerender(tree('hidden', 'visible'));
    expect(getComputedStyle(menu).display).toBe('none');
    expect(document.body).toHaveAttribute('data-account-tab-concealed');

    rerender(tree('hidden', 'hidden'));
    expect(getComputedStyle(menu).display).toBe('block');
    expect(document.body).not.toHaveAttribute('data-account-tab-concealed');
  });
});
