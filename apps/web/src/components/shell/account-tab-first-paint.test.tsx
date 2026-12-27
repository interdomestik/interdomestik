import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { AccountTabGuard } from './account-tab-guard';

const viewer = 'aaaaaaaaaaaaaaaaaaaaaaaa';

function portal() {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <AccountTabGuard viewer={viewer} landing="/sq">
        <button id="anchor">Open draft</button>
      </AccountTabGuard>
    </QueryClientProvider>
  );
}

function serverMarkup(tree: ReturnType<typeof portal>) {
  const container = document.createElement('div');
  container.innerHTML = renderToString(tree);
  return container;
}

afterEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

it('includes content in the first HTML under the hidden and inert wrapper', () => {
  const container = serverMarkup(portal());
  const content = container.querySelector('#anchor');
  expect(content?.closest('[hidden][inert]')).toBeTruthy();
});

it('reveals an equal marker before the browser can paint the hydration commit', async () => {
  localStorage.setItem(ACCOUNT_TAB_MARKER, viewer);
  let visibleAtMicrotask: boolean | undefined;
  function HydrationProbe() {
    useLayoutEffect(() => {
      queueMicrotask(() => {
        const target = container.querySelector('#anchor');
        visibleAtMicrotask = Boolean(target && !target.closest('[hidden]'));
      });
    }, []);
    return null;
  }
  const tree = (
    <>
      {portal()}
      <HydrationProbe />
    </>
  );
  const container = serverMarkup(tree);
  document.body.appendChild(container);
  // Use the normal scheduler so act() cannot flush a passive effect ahead of the probe.
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  const root = hydrateRoot(container, tree);
  try {
    await vi.waitFor(() => expect(visibleAtMicrotask).toBeDefined());
    expect(visibleAtMicrotask).toBe(true);
  } finally {
    root.unmount();
    container.remove();
    vi.unstubAllGlobals();
  }
});

it('reveals the existing node on hydration and focuses and scrolls to the initial fragment', () => {
  localStorage.setItem(ACCOUNT_TAB_MARKER, viewer);
  window.history.replaceState(null, '', '/sq/member#anchor');
  const tree = portal();
  const container = serverMarkup(tree);
  document.body.appendChild(container);
  const target = container.querySelector<HTMLButtonElement>('#anchor')!;
  expect(target).not.toBeVisible();
  const scrollIntoView = vi.fn(() => {
    expect(target).toBeVisible();
    expect(target).toHaveFocus();
  });
  target.scrollIntoView = scrollIntoView;

  render(tree, { container, hydrate: true });

  expect(screen.getByRole('button', { name: 'Open draft' })).toBe(target);
  expect(target.closest('[hidden], [inert]')).toBeNull();
  expect(scrollIntoView).toHaveBeenCalledOnce();
});
