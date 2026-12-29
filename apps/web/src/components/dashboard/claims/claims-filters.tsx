import { getPathname, Link } from '@/i18n/routing';
import { memberClaimsListHref } from '@/lib/api/claims-list-address';
import {
  MEMBER_CASE_FILTERS,
  MEMBER_STATUS_OPTIONS,
  type MemberCaseCounts,
} from '@/lib/api/member-case-filters';
import { formatNumber } from '@/lib/utils/number';
import { cn } from '@/lib/utils';
import { Input } from '@interdomestik/ui';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Form from 'next/form';
import { useId } from 'react';

export function ClaimsFilters({
  counts,
  status,
  search,
}: Readonly<{ counts?: MemberCaseCounts; status: string; search?: string }>) {
  const locale = useLocale();
  const tCommon = useTranslations('common');
  const t = useTranslations('claims');
  const tStatus = useTranslations('claims.status');
  const searchId = useId();
  const showMore = !counts || counts.all > 10 || Boolean(search);
  const primaryFilters: readonly string[] = MEMBER_CASE_FILTERS;
  const statusOptions = [
    { value: 'all', label: tCommon('all') },
    ...Object.values(MEMBER_STATUS_OPTIONS).map(value => ({ value, label: tStatus(value) })),
  ];
  const activeLabel = statusOptions.find(option => option.value === status)?.label;
  const labels = {
    all: tCommon('all'),
    'your-turn': t('memberCase.phase.you'),
    office: t('memberCase.phase.office'),
    closed: t('memberList.closedFilter'),
  };
  const action = getPathname({ href: memberClaimsListHref('all'), locale });

  return (
    <div
      className="grid min-w-0 items-start gap-2 [overflow-wrap:anywhere]"
      data-testid="member-claims-filter-region"
    >
      <fieldset className="grid min-w-0 grid-cols-2 gap-2 min-[720px]:grid-cols-4">
        <legend className="sr-only">{tCommon('filter')}</legend>
        {MEMBER_CASE_FILTERS.map(key => (
          <Link
            key={key}
            href={memberClaimsListHref(key, search)}
            prefetch={false}
            scroll={false}
            aria-current={status === key ? 'page' : undefined}
            data-testid={`member-case-filter-${key}`}
            className="flex min-h-12 min-w-11 flex-wrap items-center justify-between gap-x-2 rounded-[var(--radius)] border border-[hsl(var(--border-strong))] bg-card px-3 py-2 text-start text-[0.9375rem] font-semibold text-primary aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="min-w-0">{labels[key]}</span>
            {counts && (
              <strong>
                {formatNumber(counts[key], locale)}
                {counts.capped && '+'}
              </strong>
            )}
          </Link>
        ))}
      </fieldset>
      {showMore && (
        <Form
          key={`${status}:${search ?? ''}`}
          action={action}
          autoComplete="off"
          prefetch={false}
          scroll={false}
          className="space-y-2"
        >
          {status !== 'all' && <input type="hidden" name="status" value={status} />}
          <label htmlFor={searchId} className="block text-sm font-semibold">
            {tCommon('search')}
          </label>
          <div className="relative">
            <button
              type="submit"
              aria-label={tCommon('search')}
              className="absolute inset-y-0 start-0 grid min-w-11 place-items-center rounded-sm text-foreground/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Search aria-hidden="true" className="size-4" />
            </button>
            <Input
              id={searchId}
              name="search"
              placeholder={t('memberList.searchPlaceholder')}
              className="h-11 min-w-11 border-foreground/60 bg-[hsl(var(--surface))] ps-11 placeholder:text-foreground/70 focus-visible:ring-2 focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
              data-testid="member-claims-search-input"
              defaultValue={search}
            />
          </div>
        </Form>
      )}

      {(showMore || !primaryFilters.includes(status)) && (
        <details className="group min-w-0">
          <summary className="flex min-h-11 min-w-11 w-fit max-w-full cursor-pointer items-center gap-2 rounded-[var(--radius)] border border-[hsl(var(--border-strong))] bg-[hsl(var(--surface))] px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <span>
              {tCommon('filter')}
              {status !== 'all' && activeLabel ? ` · ${activeLabel}` : null}
            </span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
          </summary>
          <fieldset className="mt-2 flex min-w-0 flex-wrap gap-2">
            <legend className="sr-only">{t('table.status')}</legend>
            {statusOptions.map(option => {
              const isActive = status === option.value;
              return (
                <Link
                  key={option.value}
                  href={memberClaimsListHref(option.value, search)}
                  prefetch={false}
                  scroll={false}
                  aria-current={isActive ? 'page' : undefined}
                  data-testid={`member-claims-status-filter-${option.value}`}
                  className={cn(
                    'inline-flex min-h-11 min-w-11 max-w-full items-center justify-center gap-1.5 rounded-[var(--radius)] border px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:border-[CanvasText] forced-colors:focus-visible:outline',
                    isActive
                      ? 'border-primary bg-primary-mark font-semibold text-primary forced-colors:border-[Highlight]'
                      : 'border-foreground/60 text-foreground hover:bg-[hsl(var(--surface-strong))]'
                  )}
                >
                  {isActive && <Check aria-hidden="true" className="size-4 shrink-0" />}
                  {option.label}
                </Link>
              );
            })}
          </fieldset>
        </details>
      )}
    </div>
  );
}
