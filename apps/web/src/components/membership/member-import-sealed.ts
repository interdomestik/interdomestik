import { isAccountTabLeaving } from '@/lib/account-tab-browser';

// The one thing an import screen keeps when it forgets everything else: an original request whose
// effect nobody has confirmed. State and components hold it without being able to read it.

declare const content: unique symbol;
export type Sealed<T> = Readonly<{ [content]: T }>;
const contents = new WeakMap<object, unknown>();

export function seal<T>(value: T): Sealed<T> {
  const sealed = Object.freeze({}) as Sealed<T>;
  contents.set(sealed, value);
  return sealed;
}

/** Only the request modules open one, to ask the server about it. A test holds that rule. */
export const openSealed = <T>(sealed: Sealed<T>): T => contents.get(sealed) as T;

/** What a new screen needs to ask about a write that an earlier screen of this tab sent. */
export type Held<Original, About> = Readonly<{
  /** The tag of the tenant, live session, actor and role that sent it. */
  viewer: string;
  sent: Sealed<Original>;
  about: About;
}>;
type Screen = 'staff' | 'review';
// The memory of this tab, and nothing else: a new document starts without it. Only effects write
// it, so it stays empty on the server.
let tab: Readonly<{ screen: Screen; held: Held<unknown, unknown> }> | null = null;

/** Leaving the document ends the memory of the tab, so the browser asks the person first. */
function warn(event: Event) {
  if (!isAccountTabLeaving()) event.preventDefault();
}

/**
 * Mirrors what a screen owes, so that it outlives the screen. Nothing owed clears the screen's own
 * record, and a confirmed viewer also clears one of any other viewer.
 */
export function hold(
  screen: Screen,
  viewer: string | null,
  held: Held<unknown, unknown> | null
): void {
  if (held) tab = { screen, held };
  else if (tab?.screen === screen || (viewer !== null && tab?.held.viewer !== viewer)) tab = null;
  if (tab && !isAccountTabLeaving()) globalThis.addEventListener('beforeunload', warn);
  else globalThis.removeEventListener('beforeunload', warn);
}

/** The record of an earlier screen of the same kind. Its viewer is not confirmed again yet. */
export const recall = <Original, About>(screen: Screen): Held<Original, About> | null =>
  tab?.screen === screen ? (tab.held as Held<Original, About>) : null;
