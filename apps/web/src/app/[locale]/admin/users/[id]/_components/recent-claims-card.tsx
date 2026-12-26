import { OpsStatusBadge } from '@/components/ops/OpsStatusBadge';
import { CaseTable } from '@/components/office/case-table';
import styles from '@/components/office/case-table.module.css';
import { StateBlock } from '@/components/office/office-parts';
import { OPS_TEST_IDS } from '@/components/ops/testids';
import { toOpsBadgeVariant } from '@/components/ops/adapters/status';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { Button } from '@interdomestik/ui/components/button';
import { TableCell, TableRow } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';
import { formatPilotDate } from '@/lib/utils/date';

interface RecentClaim {
  id: string;
  title: string | null;
  status: string;
  claimAmount: string | null;
  currency: string | null;
  createdAt: Date | null;
}

export async function RecentClaimsCard({
  locale,
  recentClaims,
  queryString,
}: {
  locale: string;
  recentClaims: RecentClaim[];
  queryString?: string;
}): Promise<React.JSX.Element> {
  const t = await getTranslations({ locale, namespace: 'admin.member_profile' });
  const tClaims = await getTranslations({ locale, namespace: 'claims' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });

  const withAdminContext = (href: string) => {
    if (!queryString) return href;

    const [path, destinationQuery] = href.split('?');
    const merged = new URLSearchParams(queryString);
    if (destinationQuery) {
      const destinationParams = new URLSearchParams(destinationQuery);
      const destinationKeys = new Set(Array.from(destinationParams.keys()));
      for (const key of destinationKeys) {
        merged.delete(key);
        for (const value of destinationParams.getAll(key)) {
          merged.append(key, value);
        }
      }
    }

    const next = merged.toString();
    return next ? `${path}?${next}` : path;
  };

  // One encoded path segment; a blank id or one with no addressable detail URL ('..') has no case
  // to open, so it gets no link rather than `/admin/claims/` or its parent.
  const claimHref = (id: string) => {
    const segment = id.trim() ? toLinkPathSegment(id) : null;
    return segment ? withAdminContext(`/admin/claims/${segment}`) : null;
  };

  const columns = [
    tClaims('table.title'),
    tClaims('table.status'),
    tClaims('table.created'),
    t('actions.view_claim'),
  ];

  const renderClaimAction = (claim: RecentClaim) => {
    const href = claimHref(claim.id);
    if (!href) return null;
    return (
      <Button
        asChild
        variant="link"
        className="min-h-11 max-w-full whitespace-normal !px-0 underline"
      >
        <Link href={href}>
          {t('actions.view_claim')}
          {claim.title ? <span className="sr-only">: {claim.title}</span> : null}
        </Link>
      </Button>
    );
  };

  const title = t('sections.recent_claims');
  if (recentClaims.length === 0) {
    return (
      <section className="min-w-0 space-y-3" data-testid={OPS_TEST_IDS.TABLE.ROOT}>
        <h2>{title}</h2>
        <div data-testid={OPS_TEST_IDS.TABLE.EMPTY}>
          <StateBlock
            kind="empty"
            title={t('labels.no_claims')}
            description={undefined}
            headingLevel={3}
          />
        </div>
      </section>
    );
  }

  const rows = recentClaims.map(claim => (
    <TableRow
      key={claim.id}
      role="row"
      className={`${styles.case} ${styles.stacked}`}
      data-testid={OPS_TEST_IDS.TABLE.ROW}
    >
      <TableCell role="cell">
        <div className="font-semibold">{claim.title}</div>
        <small>
          {claim.claimAmount ? `${claim.claimAmount} ${claim.currency || 'EUR'}` : tCommon('none')}
        </small>
      </TableCell>
      <TableCell role="cell">
        <span aria-hidden="true" className={styles.label} data-label={tClaims('table.status')} />
        <OpsStatusBadge
          variant={toOpsBadgeVariant(claim.status)}
          label={tClaims(`status.${claim.status}` as never)}
        />
      </TableCell>
      <TableCell role="cell">
        <span aria-hidden="true" className={styles.label} data-label={tClaims('table.created')} />
        {formatPilotDate(claim.createdAt || undefined, locale, tCommon('none'))}
      </TableCell>
      <TableCell role="cell" data-testid={OPS_TEST_IDS.TABLE.ACTIONS}>
        {renderClaimAction(claim)}
      </TableCell>
    </TableRow>
  ));

  return (
    <section className="min-w-0 space-y-3">
      <h2>{title}</h2>
      <CaseTable
        testId={OPS_TEST_IDS.TABLE.ROOT}
        caption={title}
        columns={columns}
        groups={[{ key: 'recent', rows }]}
      />
    </section>
  );
}
