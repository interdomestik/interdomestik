export type LocaleQueryRetention =
  readonly string[] | ((query: URLSearchParams) => URLSearchParams);

export function retainQueryKeys(query: URLSearchParams, keys: readonly string[]): URLSearchParams {
  const retainedKeys = new Set(keys);
  const retained = new URLSearchParams();
  for (const [key, value] of query) {
    if (retainedKeys.has(key)) retained.append(key, value);
  }
  return retained;
}

/**
 * The address of the same page for a change of the language. Nothing of the query goes along unless
 * the page names it, so a token or another private value is never copied to the new address.
 */
export function localeSwitchHref(
  pathname: string,
  search: string,
  retainedQueryKeys: LocaleQueryRetention
): string {
  const params = new URLSearchParams(search);
  const retained =
    typeof retainedQueryKeys === 'function'
      ? retainedQueryKeys(params)
      : retainQueryKeys(params, retainedQueryKeys);
  const query = retained.toString();
  return query ? `${pathname}?${query}` : pathname;
}
