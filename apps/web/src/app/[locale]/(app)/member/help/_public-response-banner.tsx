import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
import { formatPilotDateTime } from '@/lib/utils/date';
import { getMemberLatestPublicResponse } from '@interdomestik/domain-claims/support-handoffs/response';
import { MessageSquareText } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { MemberReplyForm } from './_member-reply-form';
import { PublicResponseAcknowledgementForm } from './_public-response-acknowledgement-form';

type SelectedClaim = {
  id: string;
} | null;

type PublicResponseBannerProps = {
  handoffId?: string | null;
  locale: string;
  selectedClaim: SelectedClaim;
};

export async function PublicResponseBanner({
  handoffId,
  locale,
  selectedClaim,
}: Readonly<PublicResponseBannerProps>): Promise<React.JSX.Element | null> {
  const admission = await requireAdmittedMember();
  if (!admission.ok) return null;
  const { authority, session } = admission.authorized;
  const memberId = session.user.id;
  let response: Awaited<ReturnType<typeof getMemberLatestPublicResponse>>;
  try {
    response = await getMemberLatestPublicResponse({
      authority,
      claimId: selectedClaim?.id ?? null,
      handoffId: handoffId ?? null,
      memberId,
    });
  } catch (error) {
    console.error('Member support handoff public response lookup failed', error);
    return null;
  }

  if (!response?.publicResponse || !response.publicResponseAt) {
    return null;
  }

  const t = await getTranslations({ locale, namespace: 'claims.memberCase.office' });
  const updatedAt = formatPilotDateTime(response.publicResponseAt, locale, '');
  const acknowledgedAt = response.publicResponseAcknowledgedAt
    ? formatPilotDateTime(response.publicResponseAcknowledgedAt, locale, '')
    : null;
  const acknowledgementPermalink = `/${locale}/member/help?handoffId=${encodeURIComponent(response.handoffId)}`;
  const hasMemberReply = !!response.memberReply && response.memberReplyAt != null;
  const memberReplySlot = hasMemberReply ? null : (
    <MemberReplyForm
      expectedPublicResponseVersion={response.publicResponseVersion}
      handoffId={response.handoffId}
      labels={{
        alreadyReplied: t('memberReply.alreadyReplied'),
        error: t('memberReply.error'),
        label: t('memberReply.label'),
        placeholder: t('memberReply.placeholder'),
        required: t('memberReply.required'),
        stale: t('memberReply.stale'),
        submit: t('memberReply.submit'),
        submitting: t('memberReply.submitting'),
        success: t('memberReply.sent'),
        tooLong: t('memberReply.tooLong'),
      }}
      locale={locale}
      permalink={acknowledgementPermalink}
    />
  );

  return (
    <div
      className="mb-4 flex gap-3 rounded-[var(--radius-panel)] border border-[hsl(var(--info-border))] bg-[hsl(var(--primary-soft))] px-3 py-3 text-base"
      data-testid="member-support-handoff-public-response"
    >
      <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-2 [overflow-wrap:anywhere]">
        <div className="text-[0.9375rem] font-semibold text-primary">
          {t('publicResponse.title')}
        </div>
        <p
          className="whitespace-pre-wrap break-words leading-6"
          data-testid="member-support-handoff-public-response-text"
        >
          {response.publicResponse}
        </p>
        <div
          className="text-[0.9375rem] text-muted-foreground"
          data-testid="member-support-handoff-public-response-updated"
        >
          {t('publicResponse.updatedAt', { date: updatedAt })}
        </div>
        <PublicResponseAcknowledgementForm
          acknowledgedAt={response.publicResponseAcknowledgedAt}
          acknowledgedAtLabel={
            acknowledgedAt ? t('publicResponse.acknowledgedAt', { date: acknowledgedAt }) : null
          }
          expectedPublicResponseVersion={response.publicResponseVersion}
          handoffId={response.handoffId}
          labels={{
            acknowledge: t('publicResponse.acknowledge'),
            acknowledgedAt: t('publicResponse.acknowledgedAt', { date: '{date}' }),
            acknowledging: t('publicResponse.acknowledging'),
            error: t('publicResponse.acknowledgementError'),
            stale: t('publicResponse.acknowledgementStale'),
          }}
          locale={locale}
          memberReplySlot={memberReplySlot}
          permalink={acknowledgementPermalink}
        />
        {hasMemberReply ? (
          <div
            className="mt-3 inline-flex items-center rounded-md border border-[hsl(var(--info-border))] bg-white/70 px-2.5 py-1.5 text-[0.9375rem] font-medium text-muted-foreground"
            data-testid="member-reply-success"
          >
            {t('memberReply.sent')}
          </div>
        ) : null}
      </div>
    </div>
  );
}
