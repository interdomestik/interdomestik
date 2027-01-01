/** Attach audit context without changing the command result's enumerable fields. */
export function withRefusalDetail<T extends object, K extends string, V>(
  result: T,
  key: K,
  value: V
): T & Record<K, V> {
  return Object.defineProperty(result, key, { value }) as T & Record<K, V>;
}
