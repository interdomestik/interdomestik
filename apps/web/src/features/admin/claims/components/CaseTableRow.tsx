import { Status, TableCell, TableRow } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { Fragment } from 'react';

import styles from '@/components/office/case-table.module.css';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDate } from '@/lib/utils/date';

import type { CaseTurn } from '../lib/case-turn';
import type { ClaimOperationalRow } from '../types';
import { getPrimaryDirectiveVariant } from './OwnerDirective';

type CaseTableRowProps = Readonly<{ claim: ClaimOperationalRow; turn: CaseTurn }>;

/** Facts that are there, one after another; a missing one leaves no gap and no dash. */
function Facts({ facts }: Readonly<{ facts: readonly (string | null | undefined)[] }>) {
  const known = facts.filter(fact => typeof fact === 'string' && fact !== '');
  if (known.length === 0) return null;
  return (
    <small>
      {known.map((fact, index) => (
        <Fragment key={fact}>
          {index > 0 && ' · '}
          <span>{fact}</span>
        </Fragment>
      ))}
    </small>
  );
}

type CategoryKey = Parameters<ReturnType<typeof useTranslations<'claims.category'>>>[0];

/** Both are medical in the domain (transition-evidence.ts); intake no longer offers them, old cases do. */
const MEDICAL_ALIASES: ReadonlySet<string> = new Set(['injury', 'invalidity']);

function categoryKey(value: string | null, isNamed: (key: CategoryKey) => boolean) {
  const known = value?.trim().toLowerCase() ?? '';
  const key = MEDICAL_ALIASES.has(known) ? 'medical' : known;
  // The translator's `has` also finds what every object inherits, and follows a dot into it.
  const isPlainName = /^[a-z_]+$/.test(key) && !(key in Object.prototype);
  return isPlainName && isNamed(key as CategoryKey) ? (key as CategoryKey) : null;
}

/** One case: a table row on a computer, the same facts as one large target on the phone. */
export function CaseTableRow({ claim, turn }: CaseTableRowProps) {
  const t = useTranslations('admin.claims_page');
  const tCategory = useTranslations('claims.category');
  const locale = useLocale();

  // /admin/claims has no one-segment static sibling of `[id]` (`number` only has the
  // two-segment `number/[claimNumber]` route), so only an empty or dot-segment id gets no link.
  const segment = toLinkPathSegment(claim.id);
  const step = getPrimaryDirectiveVariant(claim.status, claim.ownerName ?? undefined);
  const category = categoryKey(claim.category, tCategory.has);
  // A title may be blank and may be the number itself: the link always has a name, the number stands once.
  const name = claim.title.trim() || claim.claimNumber || t('case_list.columns.case');
  const updated = formatPilotDate(claim.updatedAt ?? null, locale, '');

  return (
    <TableRow className={styles.case} role="row" data-testid="claim-operational-card">
      <TableCell className={styles.title} data-testid="claim-identity">
        <h3>
          {segment === null ? (
            name
          ) : (
            <Link href={`/admin/claims/${segment}`} data-testid="view-claim">
              {name}
            </Link>
          )}
        </h3>
        <Facts
          facts={[
            claim.claimNumber === name ? null : claim.claimNumber,
            category && tCategory(category),
          ]}
        />
      </TableCell>
      <TableCell className={styles.step} data-testid="owner-directive-container">
        <span data-testid="primary-directive">
          {turn.group === 'unassigned'
            ? t('case_list.assign')
            : t(`operational_card.directive.${step}`, { name: claim.ownerName ?? '' })}
        </span>
      </TableCell>
      <TableCell className={styles.turn}>
        <Status tone={turn.tone}>{t(turn.turnKey)}</Status>
      </TableCell>
      <TableCell data-testid="state-spine">
        {t(`lifecycle_tabs.${claim.lifecycleStage}`)}
        {claim.daysInStage > 0 && (
          <Facts facts={[t('case_list.days_in_stage', { days: claim.daysInStage })]} />
        )}
      </TableCell>
      <TableCell data-testid="claim-metadata">
        {claim.memberName}
        <Facts
          facts={[
            claim.memberNumber,
            claim.branchCode,
            t(`source.origin.${claim.originType}`),
            claim.originDisplayName,
            claim.diasporaCountry &&
              t('source.diaspora_badge_country', { country: claim.diasporaCountry }),
          ]}
        />
      </TableCell>
      <TableCell className={styles.updated}>
        {updated && <span className={styles.label}>{t('table.headers.updated')} </span>}
        {updated}
      </TableCell>
    </TableRow>
  );
}
