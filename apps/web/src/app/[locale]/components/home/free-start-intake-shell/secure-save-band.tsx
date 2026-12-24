'use client';

import { formatPilotDateTime } from '@/lib/utils/date';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { DeleteDraftConfirmation } from './delete-draft-confirmation';
import { SavedDraftList } from './saved-draft-list';
import { SavedDraftContinuation, isSavedDraftContinuationReady } from './saved-draft-continuation';
import { isNeutralFrontDoor } from './secure-save-entry';
import { SecureSaveOtp } from './secure-save-otp';
import { SecureSaveActiveActions, SecureSavePrimaryActions } from './secure-save-actions';
import { parseSecureSaveCopy, parseSecureSaveReviewCopy, type SavedDraft } from './types';
import type { useDraftLifecycle } from './use-draft-lifecycle';

/**
 * Optional public presentation. Member and manager consumers omit it and keep the default
 * rendering; the public shell uses it to focus this heading after a deliberate opener click.
 */
export type SecureSavePresentation = Readonly<{
  autoFocusHeading: boolean;
  onHeadingFocused: () => void;
  saveAvailable: boolean;
}>;
// prettier-ignore
type Props = Readonly<{ allowContinuation?: boolean; hideGuestSave?: boolean; lifecycle: ReturnType<typeof useDraftLifecycle>; locale: string; manageOnly?: boolean; neutralOtpHost?: string | null; onVerifiedOwner?: (userId: string) => boolean; publicPresentation?: SecureSavePresentation; tenantId?: string | null }>;
// prettier-ignore
const resolveStatus = (lifecycle: ReturnType<typeof useDraftLifecycle>, locale: string, copy: ReturnType<typeof parseSecureSaveCopy>, reviewCopy: ReturnType<typeof parseSecureSaveReviewCopy>) => { const directStatus = lifecycle.state === 'unsupported' || lifecycle.state === 'invalid' || lifecycle.state === 'accountContext' ? reviewCopy[lifecycle.state] : copy.status[lifecycle.state]; return (directStatus ?? copy.status.error ?? '').replace('{date}', lifecycle.active ? formatPilotDateTime(lifecycle.active.updatedAt, locale, '') : ''); };

type DraftLifecycle = ReturnType<typeof useDraftLifecycle>;
// An unverified save or manage intent asks for the one-time code, unless a read admission already covers managing.
const shouldShowOtp = (lifecycle: DraftLifecycle, pending: boolean): boolean =>
  Boolean(lifecycle.intent) &&
  !lifecycle.verified &&
  !(lifecycle.intent === 'manage' && lifecycle.readAdmitted) &&
  !pending;
const shouldShowDraftList = (lifecycle: DraftLifecycle): boolean =>
  lifecycle.intent === 'manage' && (lifecycle.verified || lifecycle.readAdmitted);

export function SecureSaveBand({
  allowContinuation,
  hideGuestSave,
  lifecycle,
  locale,
  manageOnly,
  neutralOtpHost,
  onVerifiedOwner,
  publicPresentation,
  tenantId,
}: Props) {
  const t = useTranslations('freeStart');
  const copy = parseSecureSaveCopy(t.raw('secureSave'));
  const reviewCopy = parseSecureSaveReviewCopy(t.raw('secureSaveReviewCopy'));
  const [neutralFrontDoor, setNeutralFrontDoor] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SavedDraft | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const saveAvailable = publicPresentation?.saveAvailable !== false;
  // Signed-in members keep the account save button, management and "start another"; only the guest prompt copy is hidden.
  const guestSaveShown = saveAvailable && !hideGuestSave;
  const autoFocusHeading = publicPresentation?.autoFocusHeading ?? false;
  const onHeadingFocused = publicPresentation?.onHeadingFocused;
  // prettier-ignore
  useEffect(() => { setNeutralFrontDoor(isNeutralFrontDoor(neutralOtpHost)); }, [neutralOtpHost]);
  // A deliberate opener lands on this heading; nothing else here moves focus on first rendering.
  // prettier-ignore
  useEffect(() => { if (autoFocusHeading && neutralFrontDoor && headingRef.current) { headingRef.current.focus(); onHeadingFocused?.(); } }, [autoFocusHeading, neutralFrontDoor, onHeadingFocused]);
  useEffect(() => {
    if (['conflict', 'deleted'].includes(lifecycle.state)) statusRef.current?.focus();
  }, [lifecycle.state]);

  if (!neutralFrontDoor) return null;
  // prettier-ignore
  const alert = ['conflict', 'limit', 'invalid', 'unsupported', 'accountContext', 'closed', 'error'].includes(lifecycle.state);
  const pending = ['saving', 'loading'].includes(lifecycle.state);
  const status =
    lifecycle.state === 'closed'
      ? t('draft.CLOSED')
      : resolveStatus(lifecycle, locale, copy, reviewCopy);
  // An acknowledged clean draft owns the primary action, so saving and managing step back.
  const continuationReady = Boolean(allowContinuation) && isSavedDraftContinuationReady(lifecycle);
  const guestPrompt = guestSaveShown && !lifecycle.verified;
  // prettier-ignore
  return (
<section
data-testid="free-start-secure-save-band"
aria-labelledby="free-start-secure-save-heading"
className="rounded-lg border border-[hsl(var(--info-border))] bg-primary-soft p-5 sm:p-6"
>
<div className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-start">
<div>
<p className="text-sm font-semibold text-primary">
{lifecycle.verified ? t('accountDraft.ready') : copy.eyebrow}
</p>
<h3
ref={headingRef}
id="free-start-secure-save-heading"
tabIndex={publicPresentation ? -1 : undefined}
className="mt-2 text-2xl font-bold text-foreground outline-none"
>
{guestPrompt ? copy.heading : copy.manage.open}
</h3>
{guestPrompt ? <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{copy.body}</p> : null}
<p className="mt-2 max-w-3xl text-sm leading-5 text-muted-foreground">{copy.privacy}</p>
</div>
<SecureSavePrimaryActions copy={copy} lifecycle={lifecycle} manageOnly={manageOnly} saveAvailable={saveAvailable} pending={pending} continuationReady={continuationReady} />
</div>
<p
ref={statusRef}
tabIndex={-1}
role={alert ? 'alert' : 'status'}
aria-live={alert ? undefined : 'polite'}
aria-atomic="true"
data-testid="free-start-save-status"
data-state={lifecycle.state}
className={`mt-4 text-sm font-semibold outline-none ${alert ? 'text-[hsl(var(--destructive-soft-foreground))]' : 'text-foreground'}`}
>
{status}
</p>
<SavedDraftContinuation copy={copy.continuation} enabled={allowContinuation} lifecycle={lifecycle} locale={locale} />
{shouldShowOtp(lifecycle, pending) ? (
<SecureSaveOtp
key={lifecycle.identityKey}
locale={locale}
tenantId={tenantId}
onVerified={lifecycle.onVerified}
onVerifiedOwner={onVerifiedOwner}
/>
) : null}
<SecureSaveActiveActions copy={copy} lifecycle={lifecycle} manageOnly={manageOnly} saveAvailable={saveAvailable} pending={pending} />
{shouldShowDraftList(lifecycle) ? (
<SavedDraftList
items={lifecycle.items}
nextCursor={lifecycle.nextCursor}
onDelete={setDeleteTarget}
onLoadMore={lifecycle.loadMore}
onResume={lifecycle.resume}
state={lifecycle.state}
/>
) : null}
{deleteTarget ? (
<div className="mt-5">
<DeleteDraftConfirmation
draft={deleteTarget}
onCancel={() => setDeleteTarget(null)}
onConfirm={() => {
void lifecycle.remove(deleteTarget);
setDeleteTarget(null);
}}
/>
</div>
) : null}
</section>
);
}
