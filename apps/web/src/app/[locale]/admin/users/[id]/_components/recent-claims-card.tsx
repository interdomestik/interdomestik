import { OpsStatusBadge } from '@/components/ops/OpsStatusBadge';
import { OpsTable } from '@/components/ops/OpsTable';
import { toOpsBadgeVariant } from '@/components/ops/adapters/status';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { Button } from '@interdomestik/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui/components/card';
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
    { key: 'title', header: tClaims('table.title') },
    { key: 'status', header: tClaims('table.status') },
    { key: 'created', header: tClaims('table.created') },
  ];

  const renderClaimAction = (claim: RecentClaim) => {
    const href = claimHref(claim.id);
    if (!href) return null;
    return (
      <Button asChild size="sm" variant="outline">
        <Link href={href}>
          {t('actions.view_claim')}
          {claim.title ? <span className="sr-only">: {claim.title}</span> : null}
        </Link>
      </Button>
    );
  };

  const rows = recentClaims.map(claim => {
    return {
      id: claim.id,
      cells: [
        <div key="title" className="max-w-[240px]">
          <div className="truncate" title={claim.title ?? undefined}>
            {claim.title}
          </div>
          <div className="text-xs text-muted-foreground">
            {claim.claimAmount
              ? `${claim.claimAmount} ${claim.currency || 'EUR'}`
              : tCommon('none')}
          </div>
        </div>,
        <OpsStatusBadge
          key="status"
          variant={toOpsBadgeVariant(claim.status)}
          label={tClaims(`status.${claim.status}` as never)}
        />,
        <span key="created">
          {formatPilotDate(claim.createdAt || undefined, locale, tCommon('none'))}
        </span>,
      ],
      actions: renderClaimAction(claim),
    };
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium">{t('sections.recent_claims')}</CardTitle>
      </CardHeader>
      <CardContent>
        <OpsTable
          columns={columns}
          rows={rows}
          emptyLabel={t('labels.no_claims')}
          actionsHeader={t('actions.view_claim')}
        />
      </CardContent>
    </Card>
  );
}
