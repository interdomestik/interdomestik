'use client';

import { OfficeTable } from '@/components/office/office-table';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { isMember } from '@/lib/roles';
import { formatLastCoveredDay } from '@/lib/utils/last-covered-day';
import { membershipStatusKey } from '@/lib/utils/membership-status';
import { Button, cn } from '@interdomestik/ui';
import { Avatar, AvatarFallback, AvatarImage } from '@interdomestik/ui/components/avatar';
import { Badge } from '@interdomestik/ui/components/badge';
import { ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

const membershipStatusStyles: Record<string, string> = {
  active: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  past_due: 'bg-amber-100 text-amber-700 border-amber-200',
  paused: 'bg-slate-100 text-slate-700 border-slate-200',
  canceled: 'bg-rose-100 text-rose-700 border-rose-200',
  none: 'bg-muted text-muted-foreground border-transparent',
};

type User = {
  id: string;
  name: string | null;
  email: string;
  role: string;
  image: string | null;
  agentId: string | null;
  agent?: {
    id: string;
    name: string | null;
  } | null;
  createdAt: Date;
  unreadCount?: number;
  alertLink?: string | null;
  membershipSource?: 'sponsor' | 'subscription' | 'period' | 'none';
  subscription?: {
    status: string;
    planId: string | null;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
  } | null;
};

type UsersSectionsProps = {
  users: User[];
  /** Whether the client detail page admits this session; otherwise names are not linked. */
  canOpenProfiles: boolean;
};

type SectionProps = {
  title: string;
  count: number;
  defaultOpen?: boolean;
  children: ReactNode;
};

function Section({ title, count, defaultOpen = true, children }: Readonly<SectionProps>) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="min-w-0 rounded-md border bg-white">
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 [overflow-wrap:anywhere]"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{title}</h2>
          <span className="text-sm text-muted-foreground">({count})</span>
        </div>
        <ChevronDown
          aria-hidden="true"
          className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && <div className="border-t p-4">{children}</div>}
    </section>
  );
}

export function AgentUsersSections({
  users,
  canOpenProfiles,
}: Readonly<UsersSectionsProps>): React.JSX.Element {
  const locale = useLocale();
  const t = useTranslations('agent-members.members.table');
  const ui = useTranslations('common.interface');
  const tStatus = useTranslations('common.membershipStatus');
  const [showAllNeedsAttention, setShowAllNeedsAttention] = useState(false);
  const [showAllMembers, setShowAllMembers] = useState(false);

  if (users.length === 0) {
    return (
      <div className="rounded-md border bg-white py-16 text-center text-sm text-muted-foreground">
        {t('no_users')}
      </div>
    );
  }

  const members = users.filter(user => isMember(user.role));
  const needsAttentionRaw = members.filter(user => user.unreadCount);
  const allMembersRaw = members.filter(user => !user.unreadCount);

  const DISPLAY_LIMIT = 5;

  const needsAttention = showAllNeedsAttention
    ? needsAttentionRaw
    : needsAttentionRaw.slice(0, DISPLAY_LIMIT);
  const allMembers = showAllMembers ? allMembersRaw : allMembersRaw.slice(0, DISPLAY_LIMIT);

  const renderRows = (
    rows: User[],
    isLimited: boolean,
    onExpand: () => void,
    totalCount: number
  ) => (
    <div className="min-w-0 space-y-4 [&_tr:has([data-client-attention])]:bg-warning-soft">
      <OfficeTable
        caption={t('headers.user')}
        columns={[
          { key: 'user', label: t('headers.user') },
          { key: 'status', label: t('headers.status') },
          { key: 'plan', label: t('headers.plan') },
          { key: 'periodEnd', label: t('headers.period_end') },
          { key: 'profile', label: t('headers.actions'), isAction: true },
        ]}
        rowTestId="agent-client-row"
        rows={rows.map(member => {
          const profileSegment = canOpenProfiles ? toLinkPathSegment(member.id, ['new']) : null;
          return {
            key: member.id,
            cells: {
              user: (
                <div
                  className="flex min-w-0 flex-wrap items-center gap-3"
                  data-client-attention={member.unreadCount ? '' : undefined}
                >
                  <Avatar>
                    <AvatarImage src={member.image || ''} />
                    <AvatarFallback>{member.name?.[0]?.toUpperCase() || 'U'}</AvatarFallback>
                  </Avatar>
                  <div className="flex min-w-0 flex-[1_1_8rem] flex-col">
                    <span className="font-medium text-foreground">{member.name}</span>
                    <span className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {member.email}
                    </span>
                  </div>
                </div>
              ),
              status: (
                <div className="min-w-0">
                  <Badge
                    className={cn(
                      'max-w-full whitespace-normal break-words font-medium text-[10px] uppercase tracking-wider',
                      membershipStatusStyles[member.subscription?.status || 'none']
                    )}
                    variant="outline"
                  >
                    {tStatus(membershipStatusKey(member.subscription?.status))}
                  </Badge>
                  {member.membershipSource ? (
                    <span className="block text-xs text-muted-foreground">
                      {t('headers.source')}: {t(`source.${member.membershipSource}`)}
                    </span>
                  ) : null}
                </div>
              ),
              plan: member.subscription?.planId ? (
                <span className="min-w-0 font-bold capitalize">
                  {member.subscription.planId.replace('_', ' ')}
                </span>
              ) : (
                <span className="opacity-30">-</span>
              ),
              periodEnd: (
                <span
                  className={
                    member.subscription?.currentPeriodEnd ? 'min-w-0 font-medium' : 'opacity-30'
                  }
                >
                  {formatLastCoveredDay(
                    member.subscription?.currentPeriodEnd,
                    locale,
                    '-',
                    member.subscription?.currentPeriodStart
                  )}
                </span>
              ),
              profile:
                profileSegment === null ? null : (
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="ml-auto h-auto min-h-11 min-w-0 max-w-full whitespace-normal py-2 text-start shadow-sm [overflow-wrap:anywhere]"
                  >
                    <Link href={`/agent/clients/${profileSegment}`}>{t('view_profile')}</Link>
                  </Button>
                ),
            },
          };
        })}
      />
      {isLimited && totalCount > DISPLAY_LIMIT && (
        <div className="flex justify-center pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onExpand}
            className="h-auto min-h-11 max-w-full whitespace-normal py-2 font-bold text-primary [overflow-wrap:anywhere]"
          >
            {ui('expandAll', { count: totalCount })}
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {needsAttentionRaw.length > 0 && (
        <Section title={t('sections.attention')} count={needsAttentionRaw.length}>
          {renderRows(
            needsAttention,
            !showAllNeedsAttention,
            () => setShowAllNeedsAttention(true),
            needsAttentionRaw.length
          )}
        </Section>
      )}
      {allMembersRaw.length > 0 && (
        <Section
          title={t('sections.all')}
          count={allMembersRaw.length}
          defaultOpen={needsAttentionRaw.length === 0}
        >
          {renderRows(
            allMembers,
            !showAllMembers,
            () => setShowAllMembers(true),
            allMembersRaw.length
          )}
        </Section>
      )}
    </div>
  );
}
