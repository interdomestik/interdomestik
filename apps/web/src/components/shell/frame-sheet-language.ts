/* A language change builds the page again under the new locale. An open sheet says so here, to open
   again there with the focus on the language. The browser may refuse its storage; the sheet then
   stays closed and the language changes all the same. */
const KEY = 'frame-sheet-language';

function withStorage<T>(use: (storage: Storage) => T, refused: T): T {
  try {
    return use(window.sessionStorage);
  } catch {
    return refused;
  }
}

export function rememberOpenSheet(locale: string): void {
  if (!document.querySelector('[data-frame-sheet]')) return;
  withStorage(storage => storage.setItem(KEY, locale), undefined);
}

export const forgetOpenSheet = (): void =>
  withStorage(storage => storage.removeItem(KEY), undefined);

export const sheetWaitsFor = (locale: string): boolean =>
  withStorage(storage => storage.getItem(KEY) === locale, false);

export function takeOpenSheet(locale: string): boolean {
  const waits = sheetWaitsFor(locale);
  if (waits) forgetOpenSheet();
  return waits;
}
