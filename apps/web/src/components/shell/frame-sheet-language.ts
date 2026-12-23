/* A language change builds the page again under the new locale. An open sheet says so here, to open
   again there with the focus on the chosen language. */
const KEY = 'frame-sheet-language';

export function rememberOpenSheet(locale: string): void {
  if (document.querySelector('[data-frame-sheet]')) window.sessionStorage.setItem(KEY, locale);
}

export const sheetWaitsFor = (locale: string): boolean =>
  window.sessionStorage.getItem(KEY) === locale;

export function takeOpenSheet(locale: string): boolean {
  const waits = sheetWaitsFor(locale);
  if (waits) window.sessionStorage.removeItem(KEY);
  return waits;
}
