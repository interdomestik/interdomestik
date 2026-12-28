import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { AccountTabGuard } from './account-tab-guard';

const viewer = 'aaaaaaaaaaaaaaaaaaaaaaaa';

function portal(children: ReactNode = <button id="anchor">Open draft</button>) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <AccountTabGuard viewer={viewer} landing="/sq">
        {children}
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

it.each([
  { scenario: 'focus moved to an outside link', link: 'Outside' },
  { scenario: 'focus moved to an inside link', link: 'Inside' },
  { scenario: 'focus was already on an outside link', link: 'Outside', beforeWatch: true },
  { scenario: 'an inside link had focus and then blurred', link: 'Inside', blur: true },
  { scenario: 'focus did not move', link: null },
])('handles a streamed fragment when $scenario', async ({ link, beforeWatch, blur }) => {
  localStorage.setItem(ACCOUNT_TAB_MARKER, viewer);
  window.history.replaceState(null, '', '/sq/member#anchor');
  render(<a href="https://example.invalid/">Outside</a>);
  if (beforeWatch) screen.getByRole('link', { name: 'Outside' }).focus();
  render(portal(<a href="https://example.invalid/inside">Inside</a>));

  if (link && !beforeWatch) {
    const focused = screen.getByRole('link', { name: link });
    focused.focus();
    fireEvent.keyUp(focused, { key: 'Tab' });
    if (blur) focused.blur();
  }
  const focusBeforeHeading =
    link && !blur ? screen.getByRole('link', { name: link }) : document.body;
  expect(document.activeElement).toBe(focusBeforeHeading);
  const heading = document.createElement('h2');
  heading.id = 'anchor';
  heading.textContent = 'Drafts';
  const scrollIntoView = vi.fn();
  heading.scrollIntoView = scrollIntoView;
  screen.getByRole('link', { name: 'Inside' }).after(heading);
  await Promise.resolve(); // Allow the fragment observer to see the streamed heading.

  if (link) {
    expect(document.activeElement).toBe(focusBeforeHeading);
    expect(scrollIntoView).not.toHaveBeenCalled();
  } else {
    expect(heading).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledOnce();
  }
});
