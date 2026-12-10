import { getMemberActivities } from '@/actions/activities';
import { MemberNotesCard } from '@/components/agent/member-notes-card';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';

import { ActivityFeed } from './activity-feed';
import { LogActivityDialog } from './log-activity-dialog';

export async function OfficeMemberHistory({
  member,
}: Readonly<{ member: { id: string; fullName: string } }>) {
  const [activities, t] = await Promise.all([
    getMemberActivities(member.id),
    getTranslations('agent.activity'),
  ]);

  return (
    <>
      <MemberNotesCard memberId={member.id} memberName={member.fullName} />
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
