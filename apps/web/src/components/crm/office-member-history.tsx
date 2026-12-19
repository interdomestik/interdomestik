import { getMemberActivities } from '@/actions/activities';
import { getMemberNotes } from '@/actions/member-notes';
import { MemberNotesCard } from '@/components/agent/member-notes-card';
import { isNotesReadFailure } from '@/components/agent/member-notes-read';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';

import { ActivityFeed } from './activity-feed';
import { LogActivityDialog } from './log-activity-dialog';

export async function OfficeMemberHistory({
  member,
}: Readonly<{ member: { id: string; fullName: string } }>) {
  const [activities, notes, t] = await Promise.all([
    getMemberActivities(member.id),
    getMemberNotes({ memberId: member.id }),
    getTranslations('agent.activity'),
  ]);

  // A failed server read hands the card no list, so it reads again and shows the failure itself;
  // a refusal stays the generic empty list.
  const rows = notes.success ? (notes.data ?? []) : [];
  const initialNotes = isNotesReadFailure(notes) ? undefined : rows;

  return (
    <>
      <MemberNotesCard
        memberId={member.id}
        memberName={member.fullName}
        initialNotes={initialNotes}
      />
      <Card>
        <CardHeader className="flex flex-col gap-3 px-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <CardTitle>{t('section_title')}</CardTitle>
          <LogActivityDialog key={member.id} entityId={member.id} office />
        </CardHeader>
        <CardContent>
          <ActivityFeed activities={activities} />
        </CardContent>
      </Card>
    </>
  );
}
