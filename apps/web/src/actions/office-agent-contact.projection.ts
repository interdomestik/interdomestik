export type ContactPage<Row> = { requests: Row[]; nextCursor: string | null };

export type AgentContactRow = { id: string; name: string; email: string };

export type OfficeContactRow = {
  id: string;
  status: 'open' | 'contacted' | 'not_found' | 'attribution_changed';
  note: string | null;
  createdAt: string;
  completedAt: string | null;
};

export function projectAgentContactPage(
  page: ContactPage<AgentContactRow>
): ContactPage<AgentContactRow> {
  return {
    requests: page.requests.map(({ id, name, email }) => ({ id, name, email })),
    nextCursor: page.nextCursor,
  };
}
