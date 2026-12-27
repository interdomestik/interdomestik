import { formatClaimAmount } from '@/lib/utils/currency';
import { formatPilotDate } from '@/lib/utils/date';
import { useLocale, useTranslations } from 'next-intl';
import type { MemberClaimDetailOpsClaim } from './member-claim-detail-types';
import {
  DETAIL_CARD,
  DETAIL_DIVIDER,
  DETAIL_HEADING,
  DETAIL_TERM,
} from './member-claim-detail-styles';

export function MemberClaimFactsCard({
  claim,
}: Readonly<{
  claim: Pick<
    MemberClaimDetailOpsClaim,
    'description' | 'amount' | 'currency' | 'companyName' | 'category' | 'createdAt'
  >;
}>): React.JSX.Element {
  const t = useTranslations('claims');
  const tCategory = useTranslations('claims.category');
  const locale = useLocale();
  const amount = formatClaimAmount(claim.amount, claim.currency, locale);
  const facts = [
    { key: 'company', value: claim.companyName?.trim() },
    {
      key: 'category',
      value: claim.category && tCategory.has(claim.category) ? tCategory(claim.category) : null,
    },
    { key: 'amount', value: amount },
    {
      key: 'created',
      value: claim.createdAt ? formatPilotDate(claim.createdAt, locale, '') : null,
    },
  ];
  return (
    <div className={`${DETAIL_CARD} space-y-4`} data-testid="member-claim-case-details">
      <h2 className={DETAIL_HEADING}>{t('detail.caseDetails')}</h2>
      <p className="whitespace-pre-line text-sm leading-6">{claim.description}</p>
      {facts.some(fact => fact.value) ? (
        <dl className={`${DETAIL_DIVIDER} grid gap-4 text-sm sm:grid-cols-2`}>
          {facts.map(
            ({ key, value }) =>
              value && (
                <div key={key} className="min-w-0 space-y-1">
                  <dt className={DETAIL_TERM}>{t(`table.${key}`)}</dt>
                  <dd className="font-semibold break-words">{value}</dd>
                </div>
              )
          )}
        </dl>
      ) : null}
    </div>
  );
}
