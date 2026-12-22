'use client';

import { resumeFreeStartDraft } from '@/actions/free-start-drafts';
import { SecureSaveOtp } from '@/app/[locale]/components/home/free-start-intake-shell/secure-save-otp';
import {
  readSavedDraftContinuation,
  savedDraftContinuationHref,
} from '@/lib/saved-draft-continuation';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

// The code form is shared with the home intake and keeps its colours there. Here it follows the card.
const CARD = [
  'w-full min-w-0 rounded-2xl border border-border bg-card p-3.5 sm:rounded-[1.25rem] sm:p-6',
  '[&>div]:mt-0 [&>div]:border-t-0 [&>div]:pt-0 [&_h4]:text-foreground',
  '[&_input]:border-[hsl(var(--input))] [&_:focus-visible]:!ring-ring',
  '[&_[data-testid=free-start-save-send-code]]:border-primary',
  '[&_[data-testid=free-start-save-send-code]]:text-primary',
  '[&_[data-testid=free-start-save-verify]]:bg-primary',
  // A field and its button share a row only while the field keeps room for its text.
  '[&_div.grid]:flex [&_div.grid]:flex-wrap [&_div.grid>button]:flex-auto',
  '[&_div.grid>label]:flex-[999_1_14rem]',
].join(' ');

export function SavedDraftSignIn({
  locale,
  tenantId,
}: Readonly<{ locale: string; tenantId: string }>) {
  const [draftId, setDraftId] = useState<string | null>(null);
  const searchParams = useSearchParams();
  useEffect(() => {
    setDraftId(readSavedDraftContinuation(globalThis.location.hash));
  }, []);
  if (!draftId || searchParams.has('next')) return null;
  const href = savedDraftContinuationHref(locale, draftId);
  if (!href) return null;
  return (
    <div className={CARD} data-testid="saved-draft-sign-in">
      <SecureSaveOtp
        locale={locale}
        tenantId={tenantId}
        onVerified={async () => {
          // Authentication alone grants no access to this draft; recheck ownership before returning.
          const result = await resumeFreeStartDraft({ id: draftId });
          if (!result.ok) throw new Error('saved_draft_unavailable');
          globalThis.location.assign(href);
        }}
      />
    </div>
  );
}
