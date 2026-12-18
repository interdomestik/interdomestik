'use client';
import type { DraftAccount } from '@/app/[locale]/components/home/free-start-intake-shell/draft-lifecycle-editor';
import { AccountDraftStatus } from '@/app/[locale]/components/home/free-start-intake-shell/account-draft-status';
import { useAccountDraftPresentation } from '@/app/[locale]/components/home/free-start-intake-shell/use-account-draft-presentation';
import { authClient } from '@/lib/auth-client';
import { SecureSaveBand } from '@/app/[locale]/components/home/free-start-intake-shell/secure-save-band';
import {
  getIssueIds,
  getSelectedCategoryLabel,
  getSelectedIssueLabel,
  getSelectedOutcomeLabel,
} from '@/app/[locale]/components/home/free-start-intake-shell/helpers';
import {
  parseSecureSaveCopy,
  type CategoryId,
} from '@/app/[locale]/components/home/free-start-intake-shell/types';
import { useDraftLifecycle } from '@/app/[locale]/components/home/free-start-intake-shell/use-draft-lifecycle';
import { useOrganizerFlow } from '@/app/[locale]/components/home/free-start-intake-shell/use-organizer-flow';
import type { ClaimStartHandoffContext } from '@interdomestik/domain-claims/claims/types';
import { NextIntlClientProvider, useTranslations, type AbstractIntlMessages } from 'next-intl';
import { useRef, useState } from 'react';
// prettier-ignore
import { parseClaimDraftCopy, type ClaimDraftCopy, type SavedDraftSubmitCopy } from './dormant-preview';
import { ClaimDraftMainPanel } from './main-panel';
import { DraftContinuationNotice } from './draft-continuation-notice';
import { useDraftContinuation } from './use-draft-continuation';
// prettier-ignore
type Props = Readonly<{ draftAccount?: DraftAccount | null; freeStartMessages: AbstractIntlMessages; handoffContext?: ClaimStartHandoffContext | null; initialCategory?: string; locale: string; managerOnly?: boolean; neutralOtpHost?: string | null; tenantId: string }>;
// prettier-ignore
type BodyProps = Omit<Props, 'freeStartMessages'> & Readonly<{ copy: ClaimDraftCopy; handoffCountryLabel: string | null; submitCopy: SavedDraftSubmitCopy; t: (key: string, values?: Record<string, string>) => string }>;
function supportedCategory(value?: string): CategoryId | undefined {
  if (value === 'auto' || value === 'vehicle') return 'vehicle';
  return value === 'property' ? 'property' : undefined;
}
function useClaimDraftAccount(initialAccount: DraftAccount | null | undefined) {
  const { data: session, isPending } = authClient.useSession();
  const user = session?.user as { id?: string; tenantId?: string | null } | undefined;
  const lastOwner = useRef(initialAccount?.expectedContext ?? null);
  if (!isPending || (user?.id && user.tenantId)) {
    lastOwner.current =
      user?.id && user.tenantId ? { ownerUserId: user.id, tenantId: user.tenantId } : null;
  }
  const hint = lastOwner.current;
  const freshAccount = useAccountDraftPresentation(hint, initialAccount);
  return initialAccount === undefined ? undefined : freshAccount;
}
function confirmedClaimStart(
  handoff: ClaimStartHandoffContext | null | undefined,
  confirmed: boolean
) {
  return handoff && confirmed
    ? { confirmed: true as const, handoffContext: handoff, incidentCountryCode: handoff.country }
    : undefined;
}
// prettier-ignore
function ClaimDraftIntakeBody({ draftAccount: initialAccount, copy, handoffContext, handoffCountryLabel, initialCategory, locale, managerOnly, neutralOtpHost, submitCopy, t, tenantId }: BodyProps) {
  const tFree = useTranslations('freeStart');
  const draftAccount = useClaimDraftAccount(initialAccount);
  const flow = useOrganizerFlow(supportedCategory(initialCategory));
  const handoff = flow.selectedCategory === 'vehicle' ? handoffContext : null;
  const [confirmedHandoffCountry, setConfirmedHandoffCountry] = useState<ClaimStartHandoffContext['country'] | null>(null);
  const handoffCountryConfirmed = confirmedHandoffCountry === handoff?.country;
  const lifecycle = useDraftLifecycle({
    account: draftAccount,
    category: flow.selectedCategory,
    draft: flow.draft,
    onReset: flow.resetDraft,
    onResume: flow.resumeDraft,
    step: flow.step,
  });
  const continuation = useDraftContinuation(
    id => lifecycle.resume(id, { reviewOnly: true }),
    flow.stageHeadingRef
  );
  const issueIds = getIssueIds(flow.selectedCategory);
  const labels = {
    category: getSelectedCategoryLabel(tFree, flow.selectedCategory),
    issue: getSelectedIssueLabel(tFree, flow.selectedCategory, flow.draft.issueType),
    outcome: getSelectedOutcomeLabel(tFree, flow.draft.desiredOutcome),
  };
  const saveBandProps = { lifecycle, locale, manageOnly: managerOnly, hideGuestSave: Boolean(draftAccount), neutralOtpHost, tenantId };
  if (continuation.blocked) {
    return (
      <section data-testid="claim-draft-intake" data-save-behavior={lifecycle.verified ? 'account-autosave' : 'explicit-only'} className="mx-auto max-w-5xl">
        <DraftContinuationNotice continuation={continuation} copy={parseSecureSaveCopy(tFree.raw('secureSave')).continuation} locale={locale} />
      </section>
    );
  }
  // prettier-ignore
  return (
<section
data-testid="claim-draft-intake"
data-save-behavior={lifecycle.verified ? 'account-autosave' : 'explicit-only'}
className="mx-auto min-w-0 max-w-5xl space-y-4 [overflow-wrap:anywhere] sm:space-y-6 [&_:is(input,textarea,select):focus-visible]:outline [&_:is(input,textarea,select):focus-visible]:outline-2 [&_:is(input,textarea,select):focus-visible]:outline-offset-2 [&_:is(input,textarea,select):focus-visible]:outline-ring [&_:focus]:scroll-my-28"
>
<header className="space-y-1 sm:space-y-3">
<h2 className="text-xl font-bold leading-[1.35] tracking-tight text-foreground sm:text-3xl">{copy.heading}</h2>
<p className="text-base text-muted-foreground dark:text-muted-100 sm:text-lg">{copy.supporting}</p>
</header>
{flow.step !== 'preview' && flow.step !== 'complete' ? <div className="rounded-2xl border border-[#006f72]/30 bg-[#eaf5f2] p-3 text-sm font-semibold leading-6 text-[#173b43]">
{copy.truth}
</div> : null}
{initialCategory === 'travel' && <p data-testid="claim-draft-travel">{copy.unsupported}</p>}
{handoff ? (
<aside
data-testid="claim-wizard-handoff"
className="rounded-2xl border border-slate-200 bg-white p-4"
aria-label={t('wizard.handoff.title')}
>
<h3 className="font-bold text-[#001a33]">{t('wizard.handoff.title')}</h3>
<p id="claim-wizard-handoff-context" className="mt-1 text-sm text-[#526274]">{t('wizard.handoff.countryContext')}</p>
<dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
<div>
<dt className="text-[#526274]">{t('wizard.handoff.sourceLabel')}</dt>
<dd>{t('wizard.handoff.sourceValue')}</dd>
</div>
<div>
<dt className="text-[#526274]">{t('wizard.handoff.countryLabel')}</dt>
<dd>{handoffCountryLabel}</dd>
</div>
<div>
<dt className="text-[#526274]">{t('wizard.handoff.incidentLocationLabel')}</dt>
<dd>{t('wizard.handoff.incidentLocationValue')}</dd>
</div>
</dl>
<label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-[#006f72]/30 bg-[#eaf5f2] p-3 font-semibold text-[#173b43]">
<input
type="checkbox"
data-testid="claim-wizard-country-confirmation"
checked={handoffCountryConfirmed}
onChange={event => setConfirmedHandoffCountry(event.target.checked ? handoff.country : null)}
aria-describedby="claim-wizard-handoff-context"
className="mt-1 h-5 w-5 shrink-0 accent-[#006f72]"
/>
<span>{t('wizard.handoff.confirmCountry', { country: handoffCountryLabel ?? handoff.country })}</span>
</label>
</aside>
) : null}
{flow.validationError ? (
<p
ref={flow.validationErrorRef}
role="alert"
tabIndex={-1}
className="rounded-xl border border-rose-300 bg-rose-50 p-3 font-semibold text-rose-900"
>
{flow.validationError}
</p>
) : null}
{(!managerOnly || lifecycle.active || lifecycle.verified) ? (
<ClaimDraftMainPanel
signedIn={Boolean(draftAccount)}
activeDraftId={lifecycle.active?.id}
activeDraftVersion={lifecycle.active?.version}
prepareForContinuation={lifecycle.prepareForContinuation}
onContinuationRejected={lifecycle.releaseContinuation}
claimStart={confirmedClaimStart(handoff, handoffCountryConfirmed)}
confirmationRequired={Boolean(handoff && !handoffCountryConfirmed)}
confirmationRequiredCopy={t('wizard.handoff.confirmationRequired')}
copy={lifecycle.verified ? { ...copy, previewBody: tFree('accountDraft.body') } : copy}
flow={flow}
hasUnsavedChanges={lifecycle.hasUnsavedChanges}
issueIds={issueIds}
labels={labels}
managerOnly={managerOnly}
neutralOtpHost={neutralOtpHost}
submitCopy={submitCopy}
tFree={tFree}
/>
) : null}
<AccountDraftStatus lifecycle={lifecycle} locale={locale} />
<SecureSaveBand {...saveBandProps} />
</section>
);
}
export function ClaimDraftIntake({ freeStartMessages, ...props }: Props) {
  const t = useTranslations('claims');
  const tDiaspora = useTranslations('diaspora');
  const copy = parseClaimDraftCopy(t.raw('draftIntakeCopy'));
  // prettier-ignore
  const handoffCountryLabel = props.handoffContext ? tDiaspora(`selector.options.${props.handoffContext.country}`) : null;
  const submitCopy: SavedDraftSubmitCopy = {
    failed: t('wizard.submit_failed'),
    goToClaim: t('success.go_to_claim'),
    goToClaims: t('title'),
    label: t('wizard.submit_label'),
    referenceLabel: t('detail.continuity.referenceLabel'),
    reload: t('wizard.submit_reload'),
    outdated: t('wizard.submit_outdated'),
    success: t('wizard.submit_success'),
    unexpected: t('wizard.submit_unexpected'),
  };
  // prettier-ignore
  return (
<NextIntlClientProvider locale={props.locale} messages={freeStartMessages}>
<ClaimDraftIntakeBody
{...props}
copy={copy}
handoffCountryLabel={handoffCountryLabel}
submitCopy={submitCopy}
t={t}
/>
</NextIntlClientProvider>
);
}
