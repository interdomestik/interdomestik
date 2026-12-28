import type { AdminOverviewReadModel } from '@/features/admin/overview/server/get-admin-overview-data';
import { Link } from '@/i18n/routing';
import { formatClaimAmount, formatEuro } from '@/lib/utils/currency';
import { formatNumber } from '@/lib/utils/number';
import { Banknote, ChevronRight } from 'lucide-react';

import { AdminHomePanel } from './admin-home-parts';
import styles from './admin-home.module.css';
import cards from './admin-home-cards.module.css';

const PAYMENTS = '/admin/leads';

function euroDecimals(amount: number) {
  return amount % 100 === 0 ? 0 : 2;
}

export function AdminHomePayments({
  rows,
  count,
  title,
  pendingLabel,
  needsInfoLabel,
  emptyLabel,
  listLabel,
  locale,
}: Readonly<{
  rows: AdminOverviewReadModel['verificationPreview'];
  count: AdminOverviewReadModel['queueCounts']['paymentVerification'];
  title: string;
  pendingLabel: string;
  needsInfoLabel: string;
  emptyLabel: string;
  listLabel: string;
  locale: string;
}>) {
  return (
    <AdminHomePanel
      icon={Banknote}
      title={title}
      count={count === '100+' ? count : formatNumber(count, locale)}
      testId="admin-home-payments"
      open={count !== 0}
    >
      {rows.length === 0 ? (
        <p>{emptyLabel}</p>
      ) : (
        <ul>
          {rows.map(({ id, firstName, lastName, status, amount, currency }) => (
            <li key={id} className={cards.paymentItem}>
              <Link
                href={`${PAYMENTS}?${new URLSearchParams({ selected: id }).toString()}`}
                className={`${styles.target} ${cards.paymentRow}`}
                prefetch={false}
                data-testid="admin-home-payment"
              >
                <span className={cards.initials} aria-hidden="true">
                  {Array.from(firstName.trim())[0]?.toLocaleUpperCase(locale)}
                  {Array.from(lastName.trim())[0]?.toLocaleUpperCase(locale)}
                </span>
                <span className={cards.paymentIdentity}>
                  <strong>
                    {firstName} {lastName}
                  </strong>{' '}
                  <small>{status === 'needs_info' ? needsInfoLabel : pendingLabel}</small>
                </span>{' '}
                <strong className={cards.amount}>
                  {currency === 'EUR'
                    ? formatEuro(amount / 100, locale, euroDecimals(amount))
                    : (formatClaimAmount(String(amount / 100), currency, locale) ?? '—')}
                </strong>
                <ChevronRight aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link href={PAYMENTS} className={styles.listLink} prefetch={false}>
        {listLabel}
      </Link>
    </AdminHomePanel>
  );
}
