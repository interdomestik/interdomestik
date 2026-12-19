import { Link } from '@/i18n/routing';
import { Button, Input } from '@interdomestik/ui';
import { STAFF_SEARCH_MAX_LENGTH } from '@interdomestik/domain-users/admin/search-assignable-staff';
import { getTranslations } from 'next-intl/server';
import type { OpsClaimDetailSearch } from '../../server/getOpsClaimDetail';

type PageProps = {
  claimId: string;
  search: OpsClaimDetailSearch;
  nextCursor: string | null;
};

export async function ClaimDetailPageLinks({
  claimId,
  search,
  nextCursor,
  cursorKey,
}: Readonly<PageProps & { cursorKey: 'staffAfter' | 'documentsAfter' }>) {
  const { [cursorKey]: currentCursor, ...firstPageQuery } = search;
  if (!currentCursor && !nextCursor) return null;
  const [t, claims] = await Promise.all([
    getTranslations('common'),
    getTranslations('admin.claims_page'),
  ]);
  const pathname = `/admin/claims/${encodeURIComponent(claimId)}`;
  // Same-page paging: keep the reader at this list instead of the top of the case.
  const touchTarget = 'min-h-11 min-w-11';
  return (
    <nav
      aria-label={claims(cursorKey === 'staffAfter' ? 'assignment.label' : 'evidence.title')}
      className="flex flex-wrap gap-2"
    >
      {currentCursor && (
        <Button asChild variant="outline" size="sm" className={touchTarget}>
          <Link href={{ pathname, query: firstPageQuery }} prefetch={false} scroll={false}>
            {claims('first_page')}
          </Link>
        </Button>
      )}
      {nextCursor && (
        <Button asChild variant="outline" size="sm" className={touchTarget}>
          <Link
            href={{ pathname, query: { ...firstPageQuery, [cursorKey]: nextCursor } }}
            prefetch={false}
            scroll={false}
          >
            {t('next')}
          </Link>
        </Button>
      )}
    </nav>
  );
}

export async function ClaimStaffSearch({ claimId, search, nextCursor }: Readonly<PageProps>) {
  const [t, assignment] = await Promise.all([
    getTranslations('common'),
    getTranslations('admin.claims_page.assignment'),
  ]);
  return (
    <div className="space-y-2">
      <form method="get" className="flex flex-wrap items-end gap-2">
        {search.documentsAfter && (
          <input type="hidden" name="documentsAfter" value={search.documentsAfter} />
        )}
        {search.correspondencePage && (
          <input type="hidden" name="correspondencePage" value={search.correspondencePage} />
        )}
        <label className="grid min-w-0 flex-1 gap-1 text-sm">
          {assignment('search_staff')}
          <Input
            type="search"
            name="staffSearch"
            defaultValue={search.staffSearch}
            maxLength={STAFF_SEARCH_MAX_LENGTH}
          />
        </label>
        <Button type="submit" variant="outline">
          {t('search')}
        </Button>
      </form>
      <ClaimDetailPageLinks
        claimId={claimId}
        search={search}
        nextCursor={nextCursor}
        cursorKey="staffAfter"
      />
    </div>
  );
}
