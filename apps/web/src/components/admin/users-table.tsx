'use client';

import { updateUserAgent } from '@/actions/admin-users';
import { CaseTable } from '@/components/office/case-table';
import styles from '@/components/office/case-table.module.css';
import { StateBlock, Status } from '@/components/office/office-parts';
import { Link, useRouter } from '@/i18n/routing';
import { STATIC_CHILD_SEGMENTS, toLinkPathSegment } from '@/lib/link-path-segment';
import { getRoleLabel } from '@/lib/roles-i18n';
import { isMember } from '@/lib/roles';
import { Avatar, AvatarFallback, AvatarImage } from '@interdomestik/ui/components/avatar';
import { Button } from '@interdomestik/ui/components/button';
import { TableCell, TableRow } from '@interdomestik/ui';
import { formatPilotDate } from '@/lib/utils/date';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { COMPANY_OWNED_VALUE, UsersAssignmentSelect } from './users-assignment-select';

interface User {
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
  unreadClaimId?: string | null;
  memberNumber?: string | null;
  tenantClassificationPending?: boolean;
}

interface Agent {
  id: string;
  name: string | null;
}

interface UsersTableProps {
  readonly users: User[];
  readonly agents: Agent[];
  readonly assignmentChoicesAvailable?: boolean;
  readonly showEmptyState?: boolean;
  readonly caption?: string;
}

export function UsersTable({
  users,
  agents,
  assignmentChoicesAvailable = true,
  showEmptyState = true,
  caption,
}: UsersTableProps): React.JSX.Element {
  const locale = useLocale();
  const t = useTranslations('admin.users_table');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const searchParams = useSearchParams();
  const tenantIdFromQuery = searchParams.get('tenantId');

  // A dot-segment id ('.', '..') has no reachable profile URL, so it gets no link (1a w50).
  const renderProfileLink = (id: string) => {
    const segment = toLinkPathSegment(id, STATIC_CHILD_SEGMENTS.adminUsers);
    if (!segment) return null;
    return (
      <Button
        asChild
        variant="link"
        className="min-h-11 max-w-full whitespace-normal !px-0 underline"
      >
        <Link href={withUsersListContext(`/admin/users/${segment}`)}>{t('view_profile')}</Link>
      </Button>
    );
  };

  // The unread-message alert opens the claim as one encoded path segment; an id with no
  // addressable detail URL ('..', '') gets no alert link.
  const renderAlertLink = (user: Pick<User, 'unreadCount' | 'unreadClaimId'>) => {
    const segment = user.unreadClaimId ? toLinkPathSegment(user.unreadClaimId) : null;
    if (!user.unreadCount || !segment) return null;
    return (
      <Button asChild variant="outline" className="min-h-11 max-w-full whitespace-normal">
        <Link href={withUsersListContext(`/admin/claims/${segment}`)}>
          <Status tone="attention">{t('message_alert', { count: user.unreadCount })}</Status>
        </Link>
      </Button>
    );
  };

  const withUsersListContext = (href: string) => {
    const listQueryString = searchParams.toString();
    if (!listQueryString && !tenantIdFromQuery) return href;

    const [path, queryString] = href.split('?');

    const merged = new URLSearchParams(listQueryString);
    if (queryString) {
      const destinationParams = new URLSearchParams(queryString);
      const destinationKeys = new Set(Array.from(destinationParams.keys()));
      for (const key of destinationKeys) {
        merged.delete(key);
        for (const value of destinationParams.getAll(key)) {
          merged.append(key, value);
        }
      }
    }

    if (tenantIdFromQuery && !merged.get('tenantId')) {
      merged.set('tenantId', tenantIdFromQuery);
    }

    const next = merged.toString();
    return next ? `${path}?${next}` : path;
  };
  const choicesAvailable = useRef(assignmentChoicesAvailable);
  useLayoutEffect(() => {
    choicesAvailable.current = assignmentChoicesAvailable;
  }, [assignmentChoicesAvailable]);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [assignedAgents, setAssignedAgents] = useState<Record<string, string>>({});

  const getIdentityValue = (user: User) => {
    if (user.memberNumber) {
      return user.memberNumber;
    }

    const isOperatorAccount = user.role !== 'user' && user.role !== 'member';
    return isOperatorAccount ? user.id : null;
  };

  useEffect(() => {
    setAssignedAgents(current => (Object.keys(current).length ? {} : current));
  }, [users]);

  const handleAgentChange = async (userId: string, savedAssignment: string, agentId: string) => {
    if (!choicesAvailable.current) return;
    const previousValue = assignedAgents[userId] ?? savedAssignment;
    setAssignedAgents(current => ({ ...current, [userId]: agentId }));
    setLoadingId(userId);
    try {
      const result = await updateUserAgent(
        userId,
        agentId === COMPANY_OWNED_VALUE ? null : agentId
      );
      if (!result.success) {
        setAssignedAgents(current => ({ ...current, [userId]: previousValue }));
        toast.error(result.error);
      } else {
        toast.success(t('success_message'));
        router.refresh();
      }
    } catch {
      setAssignedAgents(current => ({ ...current, [userId]: previousValue }));
      toast.error(tCommon('errors.generic'));
    } finally {
      setLoadingId(null);
    }
  };

  if (showEmptyState && users.length === 0) {
    return <StateBlock kind="empty" title={t('no_users')} description={undefined} />;
  }

  const columns = [
    t('headers.user'),
    t('headers.role'),
    t('headers.identity_id'),
    t('headers.assigned_agent'),
    t('headers.joined'),
  ];

  const rows = users.map(user => (
    <TableRow key={user.id} role="row" className={`${styles.case} ${styles.stacked}`}>
      <TableCell role="cell">
        <div className="flex min-w-0 items-start gap-3">
          <Avatar className="size-9 shrink-0">
            <AvatarImage src={user.image || ''} />
            <AvatarFallback>{user.name?.[0]?.toUpperCase() || 'U'}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <span className="font-semibold">{user.name}</span>
            <small>{user.email}</small>
            <div className="flex flex-wrap items-center gap-x-2">
              {renderProfileLink(user.id)}
              {renderAlertLink(user)}
              {user.tenantClassificationPending && (
                <Status tone="attention">{t('tenant_classification_pending')}</Status>
              )}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell role="cell">
        <span aria-hidden="true" className={styles.label} data-label={t('headers.role')} />
        <span>{getRoleLabel(tCommon, user.role)}</span>
      </TableCell>
      <TableCell role="cell">
        <span aria-hidden="true" className={styles.label} data-label={t('headers.identity_id')} />
        <span className="tabular-nums">{getIdentityValue(user) ?? '-'}</span>
      </TableCell>
      <TableCell role="cell">
        <span
          aria-hidden="true"
          className={styles.label}
          data-label={t('headers.assigned_agent')}
        />
        {isMember(user.role) ? (
          <UsersAssignmentSelect
            label={t('assign_agent_for', { name: user.name?.trim() || user.email })}
            unassignedLabel={t('unassigned')}
            disabled={!assignmentChoicesAvailable || loadingId === user.id}
            value={assignedAgents[user.id] ?? (user.agentId || COMPANY_OWNED_VALUE)}
            agents={agents}
            onValueChange={value =>
              handleAgentChange(user.id, user.agentId || COMPANY_OWNED_VALUE, value)
            }
          />
        ) : (
          <span>{tCommon('none')}</span>
        )}
      </TableCell>
      <TableCell role="cell">
        <span aria-hidden="true" className={styles.label} data-label={t('headers.joined')} />
        <span>{formatPilotDate(user.createdAt, locale, '-')}</span>
      </TableCell>
    </TableRow>
  ));

  return (
    <CaseTable
      caption={caption ?? t('sections.members')}
      columns={columns}
      groups={[{ key: 'people', rows }]}
    />
  );
}
