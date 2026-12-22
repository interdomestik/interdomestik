import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemberImportTable } from './member-import-table';

// jsdom has no layout, so both widths and the resize signal are given here.
let width = 0;
let signal: () => void = () => undefined;
const observed = new Set<Element>();
/** The browser reports only an element that is observed. */
function resize(element: Element) {
  if (observed.has(element)) act(() => signal());
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => width);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        signal = callback;
      }
      observe = (element: Element) => void observed.add(element);
      disconnect = () => observed.clear();
    }
  );
});
afterEach(() => {
  observed.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('is a named keyboard stop exactly while it scrolls sideways', async () => {
  width = 300;
  render(
    <MemberImportTable caption="Groups">
      <tbody />
    </MemberImportTable>
  );
  const scroller = screen.getByRole('region', { name: 'Groups' });
  await userEvent.tab();
  expect(scroller).not.toHaveFocus();
  // 200 % text: the table no longer fits its card.
  width = 420;
  resize(screen.getByRole('table'));
  await userEvent.tab();
  expect(scroller).toHaveFocus();
  // The focused part itself is the one that scrolls, not the wrapper inside it.
  expect(scroller).toHaveClass('overflow-x-auto', '[&>div]:overflow-visible');
  expect(screen.getByRole('table', { name: 'Groups' })).toBeVisible();
  // A wider window: only the frame changes, and the stop goes away.
  width = 300;
  resize(scroller);
  expect(scroller).not.toHaveAttribute('tabindex');
});
