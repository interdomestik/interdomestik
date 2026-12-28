import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, vi } from 'vitest';

function restoreProperty(target: object, key: PropertyKey, descriptor?: PropertyDescriptor) {
  if (descriptor) Object.defineProperty(target, key, descriptor);
  else Reflect.deleteProperty(target, key);
}

// prettier-ignore
export async function expectMessageScroll(
  renderPage: () => void, reducedMotion: boolean, behavior: ScrollBehavior
) {
  const user = userEvent.setup();
  const scrollIntoView = vi.fn();
  const scrollDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  const mediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  window.matchMedia = vi.fn((query: string) => ({
    matches: reducedMotion && query === '(prefers-reduced-motion: reduce)', media: query,
    onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(),
    removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })) as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
  try {
    renderPage();
    await user.click(screen.getByText('Handling assurance', { selector: 'summary' }));
    const message = screen.getByRole('button', { name: 'Send message' });
    expect(message).toBeEnabled();
    expect(message).toHaveClass('min-h-11');
    await user.click(message);
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior, block: 'start' });
    expect(screen.getByTestId('member-claim-detail-messaging')).toHaveFocus();
  } finally {
    restoreProperty(window, 'matchMedia', mediaDescriptor);
    restoreProperty(HTMLElement.prototype, 'scrollIntoView', scrollDescriptor);
  }
}
