import { Link } from '@/i18n/routing';
import { getRoleLabel } from '@/lib/roles-i18n';
import { formatPilotDate } from '@/lib/utils/date';
import { Avatar, AvatarFallback, AvatarImage } from '@interdomestik/ui/components/avatar';
import { Badge } from '@interdomestik/ui/components/badge';
import { Button } from '@interdomestik/ui/components/button';
import { ArrowLeft, BadgeCheck, Mail } from 'lucide-react';

import { AgentClientMembership, MemberRecord } from '../_core';

interface MemberHeaderProps {
  readonly backHref?: '/agent/members' | '/agent/clients';
  readonly locale: string;
  readonly member: MemberRecord;
  readonly membership: AgentClientMembership;
  readonly t: (key: string) => string;
  readonly tCommon: (key: string) => string;
}

export function MemberHeader({
  backHref = '/agent/clients',
  member,
  membership,
  t,
  tCommon,
  locale,
}: MemberHeaderProps): React.JSX.Element {
  const { status: membershipStatus, badgeClass: membershipBadgeClass } = membership;

  return (
    <>
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <Button asChild variant="ghost" size="sm">
          <Link href={backHref} data-testid="agent-member-detail-back">
            <ArrowLeft className="h-4 w-4" />
            {t('actions.back')}
          </Link>
        </Button>
      </div>

      <div className="rounded-2xl border bg-muted/20 p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center">
            <Avatar className="h-16 w-16 shrink-0">
              <AvatarImage src={member.image || ''} />
              <AvatarFallback className="text-lg">
                {member.name?.[0]?.toUpperCase() || 'U'}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <h1 data-testid="agent-member-detail-header" className="text-2xl font-semibold">
                  {member.name || t('labels.unknown')}
                </h1>
                <Badge variant="outline">{getRoleLabel(tCommon, member.role)}</Badge>
                <Badge className={membershipBadgeClass} variant="outline">
                  {t(`status.${membershipStatus}`)}
                </Badge>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                <span className="inline-flex min-w-0 max-w-full items-center gap-2">
                  <Mail className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{member.email}</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <BadgeCheck className="h-4 w-4" />
                  {member.emailVerified
                    ? t('labels.email_verified_yes')
                    : t('labels.email_verified_no')}
                </span>
              </div>
            </div>
          </div>
          <div className="grid gap-2 text-sm text-muted-foreground">
            <div>
              <span className="font-medium text-foreground">{t('labels.member_id')}:</span>{' '}
              <span className="font-mono">
                {member.memberNumber || `ID-${member.id.slice(0, 8).toUpperCase()}`}
              </span>
            </div>
            <div>
              <span className="font-medium text-foreground">{t('labels.joined')}:</span>{' '}
              {formatPilotDate(member.createdAt, locale, tCommon('none'))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
