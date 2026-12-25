import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
import { getMemberActiveHandoffAdvisory } from '@interdomestik/domain-claims/support-handoffs/advisory';
import { AlertCircle } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

type SelectedClaim = {
  id: string;
} | null;

type AdvisoryBannerProps = {
  selectedClaim: SelectedClaim;
};

export async function AdvisoryBanner({ selectedClaim }: Readonly<AdvisoryBannerProps>) {
  const admission = await requireAdmittedMember();
  if (!admission.ok) return null;
  const { authority, session } = admission.authorized;
  const memberId = session.user.id;
  let advisory: Awaited<ReturnType<typeof getMemberActiveHandoffAdvisory>>;
  try {
    advisory = await getMemberActiveHandoffAdvisory({
      authority,
      claimId: selectedClaim?.id ?? null,
      memberId,
    });
  } catch (error) {
    console.error('Member support handoff advisory lookup failed', error);
    return null;
  }

  if (!advisory.claimMatch && advisory.activeCount <= 0) {
    return null;
  }

  const t = await getTranslations('claims.memberCase.office');
  const format = await getFormatter();

  if (advisory.claimMatch) {
    const submittedAt = format.dateTime(new Date(advisory.claimMatch.createdAt), {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    return (
      <div
        className="mb-4 flex gap-3 rounded-[var(--radius-panel)] border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] px-3 py-3 text-base"
        data-testid="member-support-handoff-advisory-claim"
      >
        <AlertCircle
          className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--warning-soft-foreground))]"
          aria-hidden="true"
        />
        <div className="space-y-1">
          <div className="font-medium">{t('advisory.claimSpecific')}</div>
          <div className="text-[0.9375rem] text-muted-foreground">
            {t('advisory.claimSpecificMeta', {
              date: submittedAt,
              status: t(`advisory.status.${advisory.claimMatch.status}`),
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="mb-4 flex gap-3 rounded-[var(--radius-panel)] border border-[hsl(var(--info-border))] bg-[hsl(var(--primary-soft))] px-3 py-3 text-base"
      data-testid="member-support-handoff-advisory-generic"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="font-medium">
        {t('advisory.genericActive', { count: advisory.activeCount })}
      </div>
    </div>
  );
}
