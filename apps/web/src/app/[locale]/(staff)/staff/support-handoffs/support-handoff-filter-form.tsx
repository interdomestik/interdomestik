import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { Button } from '@interdomestik/ui';
import type { getTranslations } from 'next-intl/server';
import { SupportHandoffFilterDisclosure } from './support-handoff-filter-disclosure';
import {
  ATTENTION_FILTERS,
  CLAIM_LINK_FILTERS,
  STATUS_FILTERS,
  URGENCY_FILTERS,
  buildSupportHandoffsHref,
  getFilterOptions,
  type readSupportHandoffFilters,
} from './support-handoff-filters';

type Props = Readonly<{
  filters: ReturnType<typeof readSupportHandoffFilters>;
  filtersLabel: string;
  locale: string;
  role: string | null | undefined;
  t: Awaited<ReturnType<typeof getTranslations<'agent-claims.claims.support_handoffs'>>>;
}>;

export function SupportHandoffFilterForm({ filters, filtersLabel, locale, role, t }: Props) {
  const {
    assigned: currentAssignment,
    attention: currentAttention,
    status: currentStatus,
    urgency: currentUrgency,
    claim: currentClaim,
    search: currentSearch,
  } = filters;
  const assignmentLabels = {
    all:
      role === 'branch_manager'
        ? t('filters.assignment.all_branch')
        : t('filters.assignment.all_staff'),
    mine: t('filters.assignment.mine'),
    unassigned: t('filters.assignment.unassigned'),
  };
  const statusLabels = {
    all: t('filters.status.all'),
    open: t('status.open'),
    accepted: t('status.accepted'),
    closed: t('status.closed'),
  };
  const urgencyLabels = {
    all: t('filters.urgency.all'),
    critical: t('urgency.critical'),
    high: t('urgency.high'),
    normal: t('urgency.normal'),
    low: t('urgency.low'),
  };
  const claimLabels = {
    all: t('filters.claim.all'),
    linked: t('filters.claim.linked'),
    unlinked: t('filters.claim.unlinked'),
  };
  const attentionLabels = {
    all: t('filters.attention.all'),
    needs_follow_up: t('filters.attention.needs_follow_up'),
  };
  const assignmentValues =
    role === 'staff' ? (['all', 'mine', 'unassigned'] as const) : (['all', 'unassigned'] as const);
  const assignmentOptions = getFilterOptions({
    current: currentAssignment,
    labels: assignmentLabels,
    values: assignmentValues,
    testPrefix: 'staff-support-handoffs-assigned-filter',
    toHref: assigned =>
      buildSupportHandoffsHref({
        assigned,
        attention: currentAttention,
        claim: currentClaim,
        search: currentSearch,
        status: currentStatus,
        urgency: currentUrgency,
      }),
  });
  const statusOptions = getFilterOptions({
    current: currentStatus,
    labels: statusLabels,
    values: currentAttention === 'needs_follow_up' ? (['accepted'] as const) : STATUS_FILTERS,
    testPrefix: 'staff-support-handoffs-status-filter',
    toHref: status =>
      buildSupportHandoffsHref({
        assigned: currentAssignment,
        attention: currentAttention,
        claim: currentClaim,
        search: currentSearch,
        status,
        urgency: currentUrgency,
      }),
  });
  const urgencyOptions = getFilterOptions({
    current: currentUrgency,
    labels: urgencyLabels,
    values: URGENCY_FILTERS,
    testPrefix: 'staff-support-handoffs-urgency-filter',
    toHref: urgency =>
      buildSupportHandoffsHref({
        assigned: currentAssignment,
        attention: currentAttention,
        claim: currentClaim,
        search: currentSearch,
        status: currentStatus,
        urgency,
      }),
  });
  const claimOptions = getFilterOptions({
    current: currentClaim,
    labels: claimLabels,
    values: CLAIM_LINK_FILTERS,
    testPrefix: 'staff-support-handoffs-claim-filter',
    toHref: claim =>
      buildSupportHandoffsHref({
        assigned: currentAssignment,
        attention: currentAttention,
        claim,
        search: currentSearch,
        status: currentStatus,
        urgency: currentUrgency,
      }),
  });
  const attentionOptions = getFilterOptions({
    current: currentAttention,
    labels: attentionLabels,
    values: ATTENTION_FILTERS,
    testPrefix: 'staff-support-handoffs-attention-filter',
    toHref: attention =>
      buildSupportHandoffsHref({
        assigned: currentAssignment,
        attention,
        claim: currentClaim,
        search: currentSearch,
        status: currentStatus,
        urgency: currentUrgency,
      }),
  });
  const hiddenFields: Array<{ name: string; value: string }> = [];
  if (currentAssignment !== 'all')
    hiddenFields.push({ name: 'assigned', value: currentAssignment });
  if (currentAttention !== 'all') hiddenFields.push({ name: 'attention', value: currentAttention });
  if (currentStatus !== 'open') hiddenFields.push({ name: 'status', value: currentStatus });
  if (currentUrgency !== 'all') hiddenFields.push({ name: 'urgency', value: currentUrgency });
  if (currentClaim !== 'all') hiddenFields.push({ name: 'claim', value: currentClaim });
  // The attention preset implies accepted status, which is not a second selection.
  const activeCount =
    hiddenFields.length + Number(!!currentSearch) - Number(currentAttention !== 'all');

  return (
    <SupportHandoffFilterDisclosure count={formatNumber(activeCount, locale)} label={filtersLabel}>
      <form
        action={`/${locale}/staff/support-handoffs`}
        className="flex flex-col gap-3 md:flex-row"
        data-testid="staff-support-handoffs-search-form"
      >
        {hiddenFields.map(field => (
          <input key={field.name} type="hidden" name={field.name} value={field.value} />
        ))}
        <input
          className="h-10 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
          name="search"
          defaultValue={currentSearch ?? ''}
          placeholder={t('filters.search_placeholder')}
          aria-label={t('filters.search_placeholder')}
          data-testid="staff-support-handoffs-search-input"
        />
        <Button type="submit" variant="outline" data-testid="staff-support-handoffs-search-submit">
          {t('filters.search')}
        </Button>
      </form>
      <div className="mt-4 grid gap-3 md:grid-cols-5">
        {[
          {
            label: t('filters.assignment.label'),
            options: assignmentOptions,
            testId: 'staff-support-handoffs-assignment-filters',
          },
          {
            label: t('filters.status.label'),
            options: statusOptions,
            testId: 'staff-support-handoffs-status-filters',
          },
          {
            label: t('filters.urgency.label'),
            options: urgencyOptions,
            testId: 'staff-support-handoffs-urgency-filters',
          },
          {
            label: t('filters.claim.label'),
            options: claimOptions,
            testId: 'staff-support-handoffs-claim-filters',
          },
          {
            label: t('filters.attention.label'),
            options: attentionOptions,
            testId: 'staff-support-handoffs-attention-filters',
          },
        ].map(group => (
          <div key={group.testId} className="space-y-2" data-testid={group.testId}>
            <p className="text-xs font-semibold uppercase text-muted-foreground">{group.label}</p>
            <div className="flex flex-wrap gap-2">
              {group.options.map(option => (
                <Button
                  key={option.value}
                  asChild
                  size="sm"
                  variant={option.isActive ? 'default' : 'outline'}
                  data-testid={option.testId}
                >
                  <Link href={option.href}>{option.label}</Link>
                </Button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </SupportHandoffFilterDisclosure>
  );
}
