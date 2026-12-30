import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createRequest } from './verification-search.fixture';
import {
  advance,
  backCalls,
  clickTestId,
  lastReplace,
  pushCalls,
  queryOf,
  renderClient,
  replaceCalls,
  resetHarness,
  searchInput,
  teardownHarness,
  typeSearch,
} from './verification-search.test-support';

const path = '/admin/leads';
const filters = 'view=history&query=sample&tag=x&tag=y';
const list = `${path}?${filters}`;
const branch = '/admin/branches/example';

function payment(id: string) {
  return `${list}&selected=${id}`;
}

function clickClose() {
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
}

function pressEscape() {
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
}

function expectList() {
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(window.location.pathname).toBe(path);
  expect(new URLSearchParams(window.location.search).has('selected')).toBe(false);
}

function renderPayments(initialUrl = list, viewerRole = 'branch_manager') {
  const harness = renderClient({
    viewerRole,
    search: queryOf(initialUrl).toString(),
    initialData: [createRequest({ id: 'receipt-a' }), createRequest({ id: 'receipt-b' })],
  });
  // The Next router requests are observed independently of their publication.
  const entries = [branch, initialUrl];
  let current = 1;

  function open(id = 'receipt-a') {
    clickTestId(`row-select-${id}`);
    expect(pushCalls().at(-1)).toEqual([payment(id), { scroll: false }]);
    entries.splice(current + 1, entries.length, payment(id));
    current++;
    harness.navigateTo(queryOf(entries[current]).toString());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  }

  function back(beforePublish?: () => void) {
    const url = entries[--current];
    act(() => {
      window.history.replaceState(null, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    beforePublish?.();
    if (url !== branch) harness.navigateTo(queryOf(url).toString());
  }

  function replace() {
    entries[current] = lastReplace()[0];
    harness.commitLastNavigation();
  }

  return { open, back, replace, unmount: harness.unmount };
}

describe('payment drawer history', () => {
  beforeEach(resetHarness);
  afterEach(teardownHarness);

  it('opens and closes twice, then goes directly back to the branch home', () => {
    const history = renderPayments();

    for (const [index, id] of ['receipt-a', 'receipt-b'].entries()) {
      history.open(id);
      clickClose();
      expect(backCalls()).toBe(index + 1);
      expect(replaceCalls()).toHaveLength(0);
      history.back();
      expectList();
      expect(window.location.search).toBe(`?${filters}`);
    }
    expect(pushCalls()).toHaveLength(2);
    history.back();
    expect(window.location.pathname).toBe(branch);
  });

  it('turns a quick second close into one Back and drops queued search', () => {
    const history = renderPayments();
    history.open();
    typeSearch('obsolete');
    clickClose();
    clickClose();
    expect(backCalls()).toBe(1);
    history.back(clickClose);
    advance(250);
    expectList();
    expect(searchInput().value).toBe('sample');
    expect(backCalls()).toBe(1);
    expect(replaceCalls()).toHaveLength(0);
  });

  it('does not push twice before the first opening publishes', () => {
    renderPayments();
    clickTestId('row-select-receipt-a');
    clickTestId('row-select-receipt-a');
    expect(pushCalls()).toHaveLength(1);
  });

  it('uses one Back on Escape', () => {
    const history = renderPayments();
    history.open();
    pressEscape();
    expect(backCalls()).toBe(1);
    history.back();
    expectList();
    expect(replaceCalls()).toHaveLength(0);
  });

  it('accepts browser Back without a second navigation and drops queued search', () => {
    const history = renderPayments();
    history.open();
    typeSearch('obsolete');
    history.back();
    expectList();
    advance(250);
    expect(searchInput().value).toBe('sample');
    expect(backCalls()).toBe(0);
    expect(replaceCalls()).toHaveLength(0);
    history.open('receipt-b');
    clickClose();
    expect(backCalls()).toBe(1);
  });

  it.each([
    ['close button', clickClose],
    ['Escape', pressEscape],
  ])('replaces an address-opened payment on %s', (_method, close) => {
    const history = renderPayments(payment('receipt-a'));
    close();
    expect(lastReplace()).toEqual([list, { scroll: false }]);
    expect(backCalls()).toBe(0);
    history.replace();
    expectList();
  });

  it('forgets local opening ownership when the page reloads', () => {
    const history = renderPayments();
    history.open();
    history.unmount();
    renderPayments(window.location.pathname + window.location.search);
    clickClose();
    expect(backCalls()).toBe(0);
    expect(lastReplace()).toEqual([list, { scroll: false }]);
  });

  it('replaces one open payment with another and takes the same entry Back', () => {
    const history = renderPayments();
    history.open();
    // The modal hides the table from assistive technology, but the row remains
    // mounted. Programmatic selection should still replace the same entry.
    clickTestId('row-select-receipt-b');
    expect(pushCalls()).toHaveLength(1);
    expect(lastReplace()).toEqual([payment('receipt-b'), { scroll: false }]);
    history.replace();
    clickClose();
    expect(backCalls()).toBe(1);
    history.back();
    expectList();
  });

  it.each(['button', 'browser Back'])('keeps a committed search after %s', close => {
    const history = renderPayments();
    history.open();
    typeSearch('new filter');
    advance(250);
    history.replace();
    expect(queryOf(lastReplace()[0]).get('selected')).toBe('receipt-a');

    if (close === 'button') {
      clickClose();
      expect(backCalls()).toBe(1);
    }
    history.back();
    expect(replaceCalls()).toHaveLength(2);
    history.replace();
    expectList();
    const params = new URLSearchParams(window.location.search);
    expect(params.get('query')).toBe('new filter');
    expect(params.getAll('tag')).toEqual(['x', 'y']);
    history.back();
    expect(window.location.pathname).toBe(branch);
  });

  it('returns to the list with the newly chosen view in one traversal', () => {
    const history = renderPayments();
    history.open();
    typeSearch('obsolete');
    clickTestId('view-queue');
    expect(backCalls()).toBe(1);
    history.back();
    history.replace();
    advance(250);
    expectList();
    expect(replaceCalls()).toHaveLength(1);
    expect(new URLSearchParams(window.location.search).get('view')).toBe('queue');
    expect(searchInput().value).toBe('sample');
  });

  it('keeps replace-only selection for other verification roles', () => {
    const history = renderPayments(list, 'admin');
    clickTestId('row-select-receipt-a');
    expect(lastReplace()).toEqual([payment('receipt-a'), { scroll: false }]);
    history.replace();
    clickClose();
    expect(lastReplace()).toEqual([list, { scroll: false }]);
    expect(pushCalls()).toHaveLength(0);
    expect(backCalls()).toBe(0);
  });
});
