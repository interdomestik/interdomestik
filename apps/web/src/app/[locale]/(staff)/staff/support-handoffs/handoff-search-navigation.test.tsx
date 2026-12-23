import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  AppRouterContext,
  type AppRouterInstance,
} from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  startTransition,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mocks, pageTree } from './_core.entry.shared.test-support';
import { applyDefaultMocks } from './_core.entry.test-support';
import {
  alerts,
  announced,
  deferred,
  inRow,
  mine,
  second,
  STALE,
} from './handoff-outcomes.test-support';

// The real form of the application router needs the application bundle and does not load in a unit
// test. This stand-in keeps its contract: with a router it opens the address there, without one the
// browser submits. The real one is proven in e2e/gate/staff-support-handoffs.spec.ts.
vi.mock('next/form', async () => {
  const { createElement, useContext } = await import('react');
  const { AppRouterContext: context } =
    await import('next/dist/shared/lib/app-router-context.shared-runtime');
  type Props = Omit<ComponentProps<'form'>, 'action'> & { action: string; prefetch?: boolean };
  const ApplicationForm = ({ action, prefetch: _prefetch, ...props }: Props) => {
    const router = useContext(context);
    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
      if (!router) return;
      event.preventDefault();
      const address = new URL(action, globalThis.location.href);
      new FormData(event.currentTarget).forEach((value, name) => {
        if (typeof value === 'string') address.searchParams.append(name, value);
      });
      router.push(address.href);
    };
    return createElement('form', { ...props, action, onSubmit });
  };
  return { default: ApplicationForm };
});

type Query = Record<string, string>;
const visited: string[] = [];

/**
 * The page segment as the router drives it: an address opened inside the application asks the server
 * for the tree of that address and commits it in place of the old one.
 */
function Router({ first }: Readonly<{ first: ReactNode }>) {
  const [tree, setTree] = useState(first);
  const open = async (href: string) => {
    visited.push(href);
    const query: Query = Object.fromEntries(new URL(href).searchParams);
    // The server answers the new address with the rows of that search.
    mocks.getQueue.mockResolvedValue(query.search === 'Second' ? [second] : [mine, second]);
    const next = await pageTree(query);
    startTransition(() => setTree(next));
  };
  const router = { push: open } as unknown as AppRouterInstance;
  return <AppRouterContext.Provider value={router}>{tree}</AppRouterContext.Provider>;
}

/** Presses the search button as staff do. True when the browser would replace the document. */
async function search(text: string) {
  fireEvent.change(screen.getByTestId('staff-support-handoffs-search-input'), {
    target: { value: text },
  });
  let isNative = true;
  const observe = (event: Event) => {
    isNative = !event.defaultPrevented;
    event.preventDefault();
  };
  globalThis.addEventListener('submit', observe);
  await act(async () => {
    fireEvent.click(screen.getByTestId('staff-support-handoffs-search-submit'));
    await Promise.resolve();
  });
  globalThis.removeEventListener('submit', observe);
  return isNative;
}

describe('a search while a step is pending', () => {
  beforeEach(() => {
    applyDefaultMocks(mocks);
    mocks.getQueue.mockResolvedValue([mine, second]);
    visited.length = 0;
  });

  it('opens the same address in the application and keeps the refusal and the reason', async () => {
    const late = deferred<unknown>();
    mocks.closeSupportHandoff.mockReturnValue(late.promise);
    render(<Router first={await pageTree({ status: 'accepted', urgency: 'critical' })} />);
    fireEvent.change(inRow(0).getByTestId('staff-support-handoff-close-reason'), {
      target: { value: 'My typed reason' },
    });
    await act(async () => {
      fireEvent.click(inRow(0).getByTestId('staff-support-handoff-close'));
      await Promise.resolve();
    });

    expect(await search('Second')).toBe(false);
    expect(visited).toHaveLength(1);
    const address = new URL(visited[0]);
    expect(address.pathname + address.search).toBe(
      '/en/staff/support-handoffs?status=accepted&urgency=critical&search=Second'
    );
    expect(screen.getAllByTestId('staff-support-handoffs-row')).toHaveLength(1);
    expect(alerts()).toEqual([]);

    await act(async () => {
      late.resolve(STALE);
      await late.promise;
    });
    expect(alerts()).toEqual([announced(mine.subject, 'actions.close', 'actions.refused')]);
    expect(screen.getByTestId('staff-support-handoff-kept-text')).toHaveValue('My typed reason');

    expect(await search('')).toBe(false);
    expect(inRow(0).getByTestId('staff-support-handoff-close-reason')).toHaveValue(
      'My typed reason'
    );
  });

  it('stays a plain GET form for a browser without the application', async () => {
    render(await pageTree({ attention: 'needs_follow_up', search: 'First' }));
    const form = screen.getByTestId<HTMLFormElement>('staff-support-handoffs-search-form');
    expect(form).toHaveAttribute('action', '/en/staff/support-handoffs');
    expect(form.method).toBe('get');
    expect(Object.fromEntries(new FormData(form))).toEqual({
      attention: 'needs_follow_up',
      status: 'accepted',
      search: 'First',
    });
    expect(await search('Second')).toBe(true);
  });

  it('follows the address when it changes without the form', async () => {
    const view = render(await pageTree({ search: 'First' }));
    const input = screen.getByTestId('staff-support-handoffs-search-input');
    view.rerender(await pageTree({ search: 'Second' }));
    expect(input).toHaveValue('Second');
    input.focus();
    fireEvent.change(input, { target: { value: 'still typing' } });
    view.rerender(await pageTree({}));
    expect(input).toHaveValue('still typing');
  });
});
