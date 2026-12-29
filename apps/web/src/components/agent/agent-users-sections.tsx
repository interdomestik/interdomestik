'use client';

import { CaseListState } from '@/components/office/case-list-state';
import { agentListLink } from '@/features/agent/list-link';
import { OfficeTable } from '@/components/office/office-table';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { isMember } from '@/lib/roles';
import { formatLastCoveredDay } from '@/lib/utils/last-covered-day';
import { membershipStatusKey } from '@/lib/utils/membership-status';
import { Button, cn, Status, type StatusTone } from '@interdomestik/ui';
import { Avatar, AvatarFallback, AvatarImage } from '@interdomestik/ui/components/avatar';
import { ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

import styles from './agent-users-sections.module.css';

const membershipStatusTones: Record<string, StatusTone> = {
  active: 'done',
  past_due: 'attention',
  canceled: 'failed',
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
  search?: string;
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
      {open && <div className={cn('border-t min-[900px]:p-4', styles.content)}>{children}</div>}
    </section>
  );
}

export function AgentUsersSections({
  users,
  search,
  canOpenProfiles,
}: Readonly<UsersSectionsProps>): React.JSX.Element {
  const locale = useLocale();
  const t = useTranslations('agent-members.members.table');
  const tList = useTranslations('common.officeList');
  const ui = useTranslations('common.interface');
  const tStatus = useTranslations('common.membershipStatus');
  const [showAllNeedsAttention, setShowAllNeedsAttention] = useState(false);
  const [showAllMembers, setShowAllMembers] = useState(false);

  if (users.length === 0) {
    return (
      <CaseListState
        kind="empty"
        title={tList(search ? 'filteredEmpty' : 'empty')}
        testId="agent-clients-empty"
      />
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
    <div
      className={cn(
        'min-w-0 space-y-4 [&_tr:has([data-client-attention])]:bg-warning-soft',
        styles.members
      )}
    >
      <OfficeTable
        flatOnMobile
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
          const status = membershipStatusKey(member.subscription?.status);
          return {
            key: member.id,
            cells: {
              user: (
                <div
                  className="flex min-w-0 flex-wrap items-center gap-3 max-[899.9px]:flex-nowrap max-[899.9px]:items-start"
                  data-client-attention={member.unreadCount ? '' : undefined}
                >
                  <Avatar className="shrink-0 max-[899.9px]:size-8">
                    <AvatarImage src={member.image || ''} />
                    <AvatarFallback>{member.name?.[0]?.toUpperCase() || 'U'}</AvatarFallback>
                  </Avatar>
                  <div className="flex min-w-0 flex-[1_1_8rem] flex-col max-[899.9px]:gap-1">
                    <span className="font-medium text-foreground [overflow-wrap:anywhere] max-[899.9px]:text-base max-[899.9px]:font-semibold">
                      {member.name}
                    </span>
                    <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                      {member.email}
                    </span>
                  </div>
                </div>
              ),
              status: (
                <div
                  className={cn('grid min-w-0 max-w-full justify-items-start gap-1', styles.status)}
                  data-wp18-theme="agent"
                >
                  <Status
                    tone={membershipStatusTones[status] ?? 'waiting'}
                    className="[&>span:last-child]:min-w-0 [&>span:last-child]:[overflow-wrap:anywhere]"
                  >
                    {tStatus(status)}
                  </Status>
                  {member.membershipSource ? (
                    <span className="text-sm text-muted-foreground">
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
                <span className="text-muted-foreground">-</span>
              ),
              periodEnd: (
                <span
                  className={
                    member.subscription?.currentPeriodEnd
                      ? 'min-w-0 font-medium'
                      : 'text-muted-foreground'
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
                    className="h-auto min-h-11 min-w-0 max-w-full whitespace-normal py-2 text-start shadow-sm [overflow-wrap:anywhere] max-[899.9px]:w-full min-[900px]:ml-auto"
                  >
                    <Link href={agentListLink(`/agent/clients/${profileSegment}`, { search })}>
                      {t('view_profile')}
                    </Link>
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
