import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useIsMobile } from '@interdomestik/ui/hooks/use-mobile';

type Listener = () => void;

/** A matchMedia that evaluates `(min-width: Npx)` against a width that may be fractional. */
function installViewport(initialWidth: number) {
  let width = initialWidth;
  const listeners = new Set<Listener>();
  const mql = {
    get matches() {
      return width >= 768;
    },
    media: '(min-width: 768px)',
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
  };
  const spy = vi
    .spyOn(globalThis, 'matchMedia')
    .mockImplementation(() => mql as unknown as MediaQueryList);
  return {
    spy,
    resize(next: number) {
      width = next;
      listeners.forEach(listener => listener());
    },
  };
}

describe('useIsMobile follows the desktop CSS query exactly', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks the same query the desktop CSS uses', () => {
    const viewport = installViewport(1024);
    renderHook(() => useIsMobile());

    expect(viewport.spy).toHaveBeenCalledWith('(min-width: 768px)');
  });

  it('takes the breakpoint of a caller whose stylesheet changes elsewhere', () => {
    const viewport = installViewport(1024);
    renderHook(() => useIsMobile(900));

    expect(viewport.spy).toHaveBeenCalledWith('(min-width: 900px)');
  });

  it.each([
    [767, true],
    [767.5, true],
    [768, false],
  ])('at %s px reports mobile = %s', (width, mobile) => {
    installViewport(width);
    const { result } = renderHook(() => useIsMobile());

    expect(result.current).toBe(mobile);
  });

  it('switches in both resize directions across the boundary', () => {
    const viewport = installViewport(1024);
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(false);

    act(() => viewport.resize(767.5));
    expect(result.current).toBe(true);

    act(() => viewport.resize(768));
    expect(result.current).toBe(false);
  });
});
