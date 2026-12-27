'use client';

import { authClient } from '@/lib/auth-client';
import { useLocale, useTranslations } from 'next-intl';
import { PricingPlanGrid } from './plan-grid';
import { SponsorCheckoutNotice } from './sponsor-checkout-notice';
import { useSponsorCheckoutNotice } from './use-sponsor-checkout-notice';

export function PricingPlanPreview({
  contact,
  freeStartAvailable,
}: Readonly<{ contact: { href: string; label: string } | null; freeStartAvailable: boolean }>) {
  const t = useTranslations('pricing');
  const locale = useLocale();
  const { data: session } = authClient.useSession();
  const { notice } = useSponsorCheckoutNotice(session?.user.id);
  return (
    <div className="space-y-6">
      {notice && <SponsorCheckoutNotice notice={notice} locale={locale} t={t} />}
      <PricingPlanGrid
        freeStartAvailable={freeStartAvailable}
        officeContact={contact}
        locale={locale}
        t={t}
      />
    </div>
  );
}
