'use client';

import { UsersTable } from '@/components/admin/users-table';
import { StateBlock } from '@/components/office/office-parts';
import { formatNumber } from '@/lib/utils/number';
import { isMember, isStaffOrAdmin } from '@/lib/roles';
import { cn } from '@interdomestik/ui';
import { ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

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
  memberNumber?: string | null;
  unreadCount?: number;
  unreadClaimId?: string | null;
};

type Agent = {
  id: string;
  name: string | null;
};

type UsersSectionsProps = {
  users: User[];
  agents: Agent[];
  assignmentChoicesAvailable?: boolean;
  filtered?: boolean;
};

type SectionProps = {
  title: string;
  count: number;
  defaultOpen?: boolean;
  children: ReactNode;
};

function Section({ title, count, defaultOpen = true, children }: SectionProps) {
  const locale = useLocale();
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="min-w-0">
      <h2>
        <button
          type="button"
          className="flex min-h-11 w-full items-center justify-between gap-2 py-2 text-start"
          onClick={() => setOpen(prev => !prev)}
          aria-expanded={open}
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-semibold">{title}</span>
            <span className="type-small tabular-nums">{formatNumber(count, locale)}</span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn('h-4 w-4 shrink-0 text-muted-foreground', open && 'rotate-180')}
          />
        </button>
      </h2>
      {open && children}
    </section>
  );
}

export function UsersSections({
  users,
  agents,
  assignmentChoicesAvailable = true,
  filtered = false,
}: Readonly<UsersSectionsProps>) {
  const t = useTranslations('admin.users_table');

  const tCommon = useTranslations('common');
  if (users.length === 0) {
    return (
      <StateBlock
        kind="empty"
        title={filtered ? tCommon('officeList.filteredEmpty') : t('no_users')}
        description={undefined}
      />
    );
  }

  const members = users.filter(user => isMember(user.role));
  const assignedMembers = members.filter(member => member.agentId);
  const companyOwnedMembers = members.filter(member => !member.agentId);
  const agentsOnly = users.filter(user => user.role === 'agent');
  const staffMembers = users.filter(user => isStaffOrAdmin(user.role));

  return (
    <div className="space-y-6">
      {assignedMembers.length > 0 && (
        <Section title={t('sections.members')} count={assignedMembers.length}>
          <UsersTable
            caption={t('sections.members')}
            users={assignedMembers}
            agents={agents}
            assignmentChoicesAvailable={assignmentChoicesAvailable}
            showEmptyState={false}
          />
        </Section>
      )}
      {companyOwnedMembers.length > 0 && (
        <Section title={t('sections.unassigned')} count={companyOwnedMembers.length}>
          <UsersTable
            caption={t('sections.unassigned')}
            users={companyOwnedMembers}
            agents={agents}
            assignmentChoicesAvailable={assignmentChoicesAvailable}
            showEmptyState={false}
          />
        </Section>
      )}
      {agentsOnly.length > 0 && (
        <Section title={t('sections.agents')} count={agentsOnly.length}>
          <UsersTable
            caption={t('sections.agents')}
            users={agentsOnly}
            agents={agents}
            assignmentChoicesAvailable={assignmentChoicesAvailable}
            showEmptyState={false}
          />
        </Section>
      )}
      {staffMembers.length > 0 && (
        <Section title={t('sections.staff')} count={staffMembers.length}>
          <UsersTable
            caption={t('sections.staff')}
            users={staffMembers}
            agents={agents}
            assignmentChoicesAvailable={assignmentChoicesAvailable}
            showEmptyState={false}
          />
        </Section>
      )}
    </div>
  );
}
