/** The page title takes the focus when the row that held it is gone; without one, the main region. */
function focusPageTitle(): void {
  const main = document.querySelector<HTMLElement>('main');
  const target = main?.querySelector<HTMLElement>('h1') ?? main;
  if (!target) return;
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

/**
 * Gives the focus back to the control that opened a decision. A decision often removes its own row
 * a moment later; the browser would then drop the focus to the top of the document. The watch ends
 * when the control is gone or the person moves on.
 */
export function returnFocus(origin: HTMLElement): void {
  if (!origin.isConnected) {
    focusPageTitle();
    return;
  }
  origin.focus();
  const watch = new MutationObserver(() => {
    if (origin.isConnected) return;
    stop();
    if (!document.activeElement || document.activeElement === document.body) focusPageTitle();
  });
  const movedOn = (event: FocusEvent) => {
    if (event.target !== origin) stop();
  };
  const stop = () => {
    watch.disconnect();
    document.removeEventListener('focusin', movedOn);
  };
  watch.observe(document.body, { childList: true, subtree: true });
  document.addEventListener('focusin', movedOn);
}
