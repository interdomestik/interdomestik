export type AgentListQuery = Readonly<{
  q?: string | string[];
  search?: string | string[];
  filter?: string | string[];
  from?: string | string[];
}>;

/** Carry only the search and filter that the fixed destination understands. */
export function agentListLink(path: string, { q, search, filter }: AgentListQuery = {}) {
  const params = new URLSearchParams();
  if (typeof q === 'string' && q) params.set('q', q);
  if (typeof search === 'string' && search) params.set('search', search);
  if (filter === 'renewals') params.set('filter', filter);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
