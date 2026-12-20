/**
 * The agent client detail page's own role admission: only a session whose primary role is `agent`
 * opens it (an admin with an explicit agent grant can list clients but is not admitted here).
 * The page and the list's profile links share this one predicate.
 */
export function canOpenAgentClientDetail(role: string | null | undefined): role is 'agent' {
  return role === 'agent';
}
