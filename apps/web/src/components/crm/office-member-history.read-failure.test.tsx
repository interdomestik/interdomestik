import { describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  getMemberNotes: vi.fn(),
  notesCard: vi.fn((_props: Record<string, unknown>) => null),
}));

vi.mock('@/actions/activities', () => ({ getMemberActivities: () => Promise.resolve([]) }));
vi.mock('@/actions/member-notes', () => ({ getMemberNotes: hoisted.getMemberNotes }));
vi.mock('@/components/agent/member-notes-card', () => ({ MemberNotesCard: hoisted.notesCard }));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('./activity-feed', () => ({ ActivityFeed: () => null }));
vi.mock('./log-activity-dialog', () => ({ LogActivityDialog: () => null }));
vi.mock('@interdomestik/ui', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => children ?? null;
  return { Card: Pass, CardContent: Pass, CardHeader: Pass, CardTitle: Pass };
});

import { OfficeMemberHistory } from './office-member-history';

async function initialNotesFor(result: unknown) {
  hoisted.getMemberNotes.mockResolvedValueOnce(result);
  const element = await OfficeMemberHistory({ member: { id: 'm1', fullName: 'Member One' } });
  const card = (element.props as { children: React.ReactElement[] }).children[0];
  return (card.props as { initialNotes?: unknown }).initialNotes;
}

describe('OfficeMemberHistory notes read (1a w56)', () => {
  it.each(['INTERNAL_SERVER_ERROR', 'RATE_LIMITED'])(
    'hands no list after a %s read, so the card reads again and shows the failure',
    async code => {
      expect(await initialNotesFor({ success: false, code })).toBeUndefined();
    }
  );

  it.each(['FORBIDDEN', 'NOT_FOUND', 'UNAUTHORIZED'])(
    'keeps a %s refusal the generic empty list',
    async code => {
      expect(await initialNotesFor({ success: false, code })).toEqual([]);
    }
  );

  it('hands the rows of a successful read', async () => {
    expect(await initialNotesFor({ success: true, data: [] })).toEqual([]);
  });
});
