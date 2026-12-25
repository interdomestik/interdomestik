import { memberCaseHref } from '@/components/dashboard/member-case-href';
import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { Link } from '@/i18n/routing';
import { getCanonicalRouteForRole } from '@/lib/canonical-routes';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { getSupportContacts } from '@/lib/support-contacts';
import {
  getMemberSupportHandoffReceipt,
  type MemberSupportHandoffReceipt,
} from '@interdomestik/domain-claims/support-handoffs/receipt';
import { Card, PageHead, Row, RowList } from '@interdomestik/ui';
import * as Sentry from '@sentry/nextjs';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';

import { AdvisoryBanner } from './_advisory-banner';
import { getMemberClaimOptions, type MemberClaimOption } from './_member-claim-options';
import { MemberHelpContacts } from './_member-help-contacts';
import { PublicResponseBanner } from './_public-response-banner';
import { MemberSupportHandoffForm } from './_support-handoff-form';
import { SupportHandoffReceipt, SupportHandoffReceiptUnread } from './_support-handoff-receipt';
import styles from './member-help.module.css';

export { generateMetadata, generateViewport } from '@/app/_segment-exports';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
type Translate = (key: string) => string;
type ReceiptRead = { ok: true; receipt: MemberSupportHandoffReceipt | null } | { ok: false };

function getSingleParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function HelpPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { authority, session } = admission.authorized;
  if (session.user.role !== 'member' && session.user.role !== 'user') {
    redirect(getCanonicalRouteForRole(session.user.role, locale) ?? `/${locale}/member`);
  }
  const query = await searchParams;
  const requestedHandoffId = getSingleParam(query.handoffId);
  const requestedClaimId = getSingleParam(query.claimId);
  const claimOptions = await getMemberClaimOptions({ requestedClaimId });
  const selectedClaim = requestedClaimId
    ? (claimOptions.find(claim => claim.id === requestedClaimId) ?? null)
    : null;
  const sourceClaimId =
    getSingleParam(query.source) === 'member_claim_detail' && selectedClaim
      ? selectedClaim.id
      : null;

  // The address may say "created"; only a stored message is confirmed.
  const createdId = getSingleParam(query.support) === 'created' ? requestedHandoffId : undefined;
  // A failed read is never "nothing arrived".
  const openedAt = new Date().toISOString();
  const read = await getMemberSupportHandoffReceipt(authority, createdId).then<
    ReceiptRead,
    ReceiptRead
  >(
    receipt => ({ ok: true, receipt }),
    (error: unknown) => {
      Sentry.captureException(error);
      return { ok: false };
    }
  );
  const created = createdId && read.ok ? read.receipt : null;
  const unread = Boolean(createdId) && !read.ok;
  // Known only when the newest message itself was asked for and the read succeeded.
  const latestHandoffId = read.ok && !createdId ? (read.receipt?.handoffId ?? null) : undefined;

  const [t, tGuides, tHelp, tNav] = await Promise.all([
    getTranslations({ locale, namespace: 'claims.memberCase' }),
    getTranslations({ locale, namespace: 'dashboard.member.home' }),
    getTranslations({ locale, namespace: 'help' }),
    getTranslations({ locale, namespace: 'dashboard.member_assistance.bottomNav' }),
  ]);

  return (
    <div
      className={styles.page}
      data-testid="member-page-ready"
      data-wp18-theme="member"
      data-density="calm"
    >
      <PageHead
        back={{ href: '/member', label: tNav('home') }}
        description={t('help.description')}
        linkAs={Link}
        title={t('help.title')}
      />

      <section className={styles.section} data-testid="member-support-handoff-card">
        {selectedClaim ? <ClaimContext claim={selectedClaim} t={t} /> : null}
        <PublicResponseBanner
          handoffId={requestedHandoffId ?? null}
          locale={locale}
          selectedClaim={selectedClaim}
        />
        {created ? <SupportHandoffReceipt locale={locale} receipt={created} /> : null}
        {unread ? (
          <SupportHandoffReceiptUnread
            retryHref={`/${locale}/member/help?support=created&handoffId=${encodeURIComponent(createdId ?? '')}`}
          />
        ) : null}
        {created || unread ? null : (
          <>
            <AdvisoryBanner selectedClaim={selectedClaim} />
            <MemberSupportHandoffForm
              claimOptions={claimOptions}
              latestHandoffId={latestHandoffId}
              memberId={session.user.id}
              openedAt={openedAt}
              selectedClaimId={selectedClaim?.id ?? null}
              sourceClaimId={sourceClaimId}
            />
          </>
        )}
      </section>

      <MemberHelpContacts
        contacts={getSupportContacts({ tenantId: session.user.tenantId, locale })}
        t={t}
      />
      <HelpGuides t={t} tGuides={tGuides} tHelp={tHelp} />
    </div>
  );
}

function ClaimContext({ claim, t }: Readonly<{ claim: MemberClaimOption; t: Translate }>) {
  const href = memberCaseHref(claim.id);
  const name = claim.claimNumber || claim.title || t('documents.caseFallback');
  return (
    <p data-testid="member-support-handoff-claim-context">
      {t('help.aboutCase')}:{' '}
      <span data-testid="member-support-handoff-claim-title">
        {href ? (
          <Link
            href={href}
            prefetch={false}
            className={styles.link}
            data-testid="member-support-handoff-claim-link"
          >
            {name}
          </Link>
        ) : (
          name
        )}
      </span>
    </p>
  );
}

function HelpGuides({
  t,
  tGuides,
  tHelp,
}: Readonly<{ t: Translate; tGuides: Translate; tHelp: Translate }>) {
  return (
    <section
      aria-labelledby="member-help-guides"
      className={styles.section}
      data-testid="member-help-guides"
    >
      <h2 id="member-help-guides">{t('help.guides')}</h2>
      <Card>
        <RowList>
          <Row
            href="/member/incident-guide"
            linkAs={Link}
            title={
              <span data-testid="member-help-incident-guide-link">
                {tGuides('qa.incident_guide')}
              </span>
            }
          />
          <Row
            href="/member/diaspora"
            linkAs={Link}
            title={<span data-testid="member-help-abroad-link">{tGuides('qa.abroad')}</span>}
          />
          <Row href="/member/rights" linkAs={Link} title={tHelp('legal.consumerRights')} />
        </RowList>
      </Card>
    </section>
  );
}
