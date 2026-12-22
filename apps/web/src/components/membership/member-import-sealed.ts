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
