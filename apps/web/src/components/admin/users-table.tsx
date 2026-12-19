'use client';

import { updateUserAgent } from '@/actions/admin-users';
import { GlassCard } from '@/components/ui/glass-card';
import { Link, useRouter } from '@/i18n/routing';
import { STATIC_CHILD_SEGMENTS, toLinkPathSegment } from '@/lib/link-path-segment';
import { getRoleLabel } from '@/lib/roles-i18n';
import { isMember } from '@/lib/roles';
import { Avatar, AvatarFallback, AvatarImage } from '@interdomestik/ui/components/avatar';
import { Badge } from '@interdomestik/ui/components/badge';
import { Button } from '@interdomestik/ui/components/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui/components/table';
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
  readonly showContainer?: boolean;
}

export function UsersTable({
  users,
  agents,
  assignmentChoicesAvailable = true,
  showEmptyState = true,
  showContainer = true,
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
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs hover:bg-blue-500/10 hover:text-blue-500 border border-white/10"
      >
        <Link href={withUsersListContext(`/admin/users/${segment}`)}>{t('view_profile')}</Link>
      </Button>
    );
  };

  // The unread-message alert opens the claim as one encoded path segment; an id with no
  // addressable detail URL ('..', '') gets no alert link.
  const alertClaimHref = (claimId: string | null | undefined) => {
    const segment = claimId ? toLinkPathSegment(claimId) : null;
    return segment ? withUsersListContext(`/admin/claims/${segment}`) : null;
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

  const tableContent = (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent border-white/10">
          <TableHead>{t('headers.user')}</TableHead>
          <TableHead>{t('headers.role')}</TableHead>
          <TableHead>{t('headers.identity_id')}</TableHead>
          <TableHead>{t('headers.assigned_agent')}</TableHead>
          <TableHead>{t('headers.joined')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map(user => (
          <TableRow
            key={user.id}
            className={`transition-colors border-white/5 ${
              user.unreadCount
                ? 'bg-amber-500/5 hover:bg-amber-500/10'
                : 'hover:bg-white/5 dark:hover:bg-white/5'
            }`}
          >
            <TableCell>
              <div className="flex items-center gap-3">
                <Avatar className="h-9 w-9 border border-white/10">
                  <AvatarImage src={user.image || ''} />
                  <AvatarFallback className="bg-white/10 text-muted-foreground">
                    {user.name?.[0]?.toUpperCase() || 'U'}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col">
                  <span className="font-medium">{user.name}</span>
                  <span className="text-xs text-muted-foreground">{user.email}</span>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {user.tenantClassificationPending && (
                      <Badge
                        variant="outline"
                        className="border-amber-200 bg-amber-50 text-amber-700"
                      >
                        {t('tenant_classification_pending')}
                      </Badge>
                    )}
                    {renderProfileLink(user.id)}
                    {!!user.unreadCount && alertClaimHref(user.unreadClaimId) && (
                      <Button
                        asChild
                        size="sm"
                        className="h-7 gap-2 px-3 text-xs font-semibold shadow-sm animate-pulse bg-amber-500 text-white hover:bg-amber-600 border-none"
                      >
                        <Link href={alertClaimHref(user.unreadClaimId) ?? ''}>
                          <span className="relative flex h-2 w-2">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/70 opacity-75" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
                          </span>
                          {t('message_alert', { count: user.unreadCount })}
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </TableCell>
            <TableCell>
              <Badge variant="outline" className="border-white/10 bg-white/5 text-muted-foreground">
                {getRoleLabel(tCommon, user.role)}
              </Badge>
            </TableCell>
            <TableCell>
              {getIdentityValue(user) ? (
                <code className="text-xs font-mono bg-white/5 px-1.5 py-0.5 rounded text-muted-foreground">
                  {getIdentityValue(user)}
                </code>
              ) : (
                <span className="text-muted-foreground text-xs">-</span>
              )}
            </TableCell>
            <TableCell>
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
                <span className="text-sm text-muted-foreground">{tCommon('none')}</span>
              )}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {formatPilotDate(user.createdAt, locale, '-')}
            </TableCell>
          </TableRow>
        ))}
        {showEmptyState && users.length === 0 && (
          <TableRow>
            <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
              {t('no_users')}
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );

  if (!showContainer) {
    return tableContent;
  }

  return <GlassCard className="overflow-x-auto p-0">{tableContent}</GlassCard>;
}
