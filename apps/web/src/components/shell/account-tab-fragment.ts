import { focusPageRegion } from './page-focus';

const FRAGMENT_GRACE_MS = 1_000;

function isVisibleFragmentTarget(target: HTMLElement): boolean {
  if (target.closest('[hidden], [inert]')) return false;
  if (target.checkVisibility) return target.checkVisibility({ visibilityProperty: true });
  if (getComputedStyle(target).visibility !== 'visible') return false;
  for (let node: HTMLElement | null = target; node; node = node.parentElement) {
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

export function watchFragment(content: HTMLDivElement, onFinish: () => void) {
  const hash = window.location.hash;
  if (hash.length < 2) return;
  let id = hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // A fragment with invalid percent escapes may still match a literal ID.
  }

  const events = new AbortController();
  const observer = new MutationObserver(reveal);
  let expiry: number | undefined;
  let deadline = Infinity;

  function stop() {
    observer.disconnect();
    events.abort();
    window.clearTimeout(expiry);
  }

  function finish() {
    stop();
    onFinish();
  }

  function findTarget() {
    // The streamed copy can still be hidden when the confirmed wrapper is revealed.
    return Array.from(content.querySelectorAll<HTMLElement>('[id]')).find(
      node => node.id === id && isVisibleFragmentTarget(node)
    );
  }

  function onFocusIn(event: FocusEvent) {
    if (event.target !== findTarget()) finish();
  }

  function reveal() {
    if (events.signal.aborted || content.hidden) return;
    if (window.location.hash !== hash || performance.now() >= deadline) {
      finish();
      return;
    }
    const target = findTarget();
    if (!target) return;

    finish();
    const { activeElement } = document;
    if (activeElement && activeElement !== document.body && activeElement !== target) return;

    target.focus({ preventScroll: true });
    if (
      document.activeElement !== target &&
      target.tabIndex === -1 &&
      !target.hasAttribute('tabindex')
    ) {
      focusPageRegion(target);
    }
    target.scrollIntoView();
  }

  function endAfterLoad() {
    const navigation = performance.getEntriesByType?.('navigation')[0];
    const loadedAt =
      navigation && 'loadEventStart' in navigation
        ? Number(navigation.loadEventStart) || performance.now()
        : performance.now();
    deadline = loadedAt + FRAGMENT_GRACE_MS;
    expiry = window.setTimeout(finish, Math.max(0, deadline - performance.now()));
  }

  const { signal } = events;
  for (const type of [
    'pointerdown',
    'click',
    'keydown',
    'input',
    'wheel',
    'touchmove',
    'scroll',
    'hashchange',
    'pagehide',
  ]) {
    window.addEventListener(type, finish, { capture: true, passive: true, signal });
  }
  window.addEventListener('focusin', onFocusIn, { capture: true, signal });
  if (document.readyState === 'complete') endAfterLoad();
  else window.addEventListener('load', endAfterLoad, { once: true, signal });
  observer.observe(content, {
    attributeFilter: ['class', 'hidden', 'id', 'inert', 'style'],
    childList: true,
    subtree: true,
  });
  return { reveal, stop };
}
