import { Avatar, AvatarFallback, AvatarImage } from '@interdomestik/ui/components/avatar';
import { PageHead, Status, type StatusTone } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';
import { getRoleLabel } from '@/lib/roles-i18n';
import { formatPilotDate } from '@/lib/utils/date';

export async function UserProfileHeader({
  locale,
  member,
  membershipStatus,
  membershipTone,
  isMembershipProfile,
}: {
  locale: string;
  member: {
    id: string;
    memberNumber?: string | null;
    tenantClassificationPending?: boolean;
    name: string | null;
    email: string;
    image: string | null;
    role: string;
    emailVerified: Date | null;
    createdAt: Date;
  };
  membershipStatus: string;
  membershipTone: StatusTone;
  isMembershipProfile: boolean;
}): Promise<React.JSX.Element> {
  const t = await getTranslations({ locale, namespace: 'admin.member_profile' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });

  return (
    <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]" data-testid="user-profile-header">
      <PageHead
        className="!mb-0"
        title={member.name || t('labels.unknown')}
        status={
          <>
            <Status tone={membershipTone}>
              {t(`status.${isMembershipProfile ? membershipStatus : 'operator'}`)}
            </Status>
            {member.tenantClassificationPending && (
              <Status tone="attention">{t('labels.tenant_review_pending')}</Status>
            )}
          </>
        }
      />
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <Avatar className="size-11 shrink-0">
          <AvatarImage src={member.image || ''} />
          <AvatarFallback>{member.name?.[0]?.toUpperCase() || 'U'}</AvatarFallback>
        </Avatar>
        <div className="type-small min-w-0">
          <p>{member.email}</p>
          <p>{getRoleLabel(tCommon, member.role)}</p>
          <p>
            {t(member.emailVerified ? 'labels.email_verified_yes' : 'labels.email_verified_no')}
          </p>
        </div>
      </div>
      <dl className="type-small flex flex-wrap gap-x-6 gap-y-1">
        <div className="flex min-w-0 flex-wrap gap-x-1.5">
          <dt>{t(isMembershipProfile ? 'labels.member_id' : 'labels.account_id')}:</dt>
          <dd className="min-w-0 font-semibold tabular-nums">{member.memberNumber || member.id}</dd>
        </div>
        <div className="flex flex-wrap gap-x-1.5">
          <dt>{t('labels.joined')}:</dt>
          <dd>{formatPilotDate(member.createdAt, locale, tCommon('none'))}</dd>
        </div>
      </dl>
    </div>
  );
}
