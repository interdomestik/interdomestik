/* A link in the phone's open sheet leads to another page. The sheet then gives the focus to that page
   and not back to the button that opened it, and the page takes it again when it is there: another
   portal builds its own frame, and the focus would be lost with the old one. */
const WAIT_MS = 10_000;

const asked = { bySheet: false, byPageUntil: 0 };

export function askPageFocus(): void {
  asked.bySheet = true;
  asked.byPageUntil = Date.now() + WAIT_MS;
}

/** A sheet that opens starts without the answer of an earlier one. */
export function forgetPageFocus(): void {
  asked.bySheet = false;
  asked.byPageUntil = 0;
}

/** For the sheet that closes: was it left for a page? */
export function sheetLeftForPage(): boolean {
  const left = asked.bySheet;
  asked.bySheet = false;
  return left;
}

/** For the page that arrives: did a sheet lead here just now? */
export function pageTakesFocus(): boolean {
  const waits = Date.now() < asked.byPageUntil;
  asked.byPageUntil = 0;
  return waits;
}

/**
 * The page's region can hold the focus only while it has it. If it always could, a stray click on
 * the page would take the focus from a heading or control that a finished action gave it to.
 */
export function focusPageRegion(region: HTMLElement | null | undefined): void {
  if (!region) return;
  region.tabIndex = -1;
  region.addEventListener('blur', () => region.removeAttribute('tabindex'), { once: true });
  region.focus({ preventScroll: true });
}
