'use client';

import {
  createClaimFromSavedDraft,
  lookupSavedDraftClaim,
} from '@/actions/claims/create-from-saved-draft';
import { startCriticalAction } from '@/lib/observability/critical-action';
import { isDraftContinuationCurrent } from '@/app/[locale]/components/home/free-start-intake-shell/draft-lifecycle-continuation';
import { isOutdatedServerAction } from '@/lib/saved-draft-deployment-recovery';
import type { ClaimStartHandoffContext } from '@interdomestik/domain-claims/claims/types';
import { useLocale } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';

type Claim = { id: string; number: string };
type LookupStatus = 'idle' | 'checking' | 'found' | 'not_found' | 'error';
type LookupState = {
  claim: Claim | null;
  identity: string | null;
  origin: 'background_lookup' | 'user_submit' | null;
  status: LookupStatus;
};
type Options = Readonly<{
  prepareForContinuation?: () => Promise<{ id: string; version: number } | null>;
  onContinuationRejected?: (receipt?: { id: string; version: number } | null) => void;
  draftId?: string | null;
  draftVersion?: number | null;
  eligible: boolean;
  failedCopy: string;
  claimStart?: {
    confirmed: true;
    handoffContext: ClaimStartHandoffContext;
    incidentCountryCode: ClaimStartHandoffContext['country'];
  };
  unexpectedCopy: string;
  outdatedCopy?: string;
}>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isSavedDraftId = (value?: string | null) => Boolean(value && UUID.test(value));

export function useSavedDraftClaim(options: Options) {
  const pageLocale = useLocale();
  const { claimStart, draftId, draftVersion, eligible, failedCopy, unexpectedCopy, outdatedCopy } =
    options;
  const validId = isSavedDraftId(draftId);
  const identity = validId && draftVersion ? `${draftId!.toLowerCase()}:${draftVersion}` : null;
  const initialStatus: LookupStatus = identity ? 'checking' : 'idle';
  const [lookup, setLookup] = useState<LookupState>({
    claim: null,
    identity,
    origin: null,
    status: initialStatus,
  });
  const [failure, setFailure] = useState<{
    identity: string;
    message: string;
    needsReload?: boolean;
  } | null>(null);
  const [pending, startTransition] = useTransition();
  const submitting = useRef(false);
  const current =
    lookup.identity === identity
      ? lookup
      : { claim: null, identity, origin: null, status: initialStatus };

  useEffect(() => {
    let active = true;
    if (!identity || !draftId) {
      setLookup({ claim: null, identity: null, origin: null, status: 'idle' });
      return () => {
        active = false;
      };
    }
    setLookup({ claim: null, identity, origin: null, status: 'checking' });
    setFailure(null);
    lookupSavedDraftClaim({ id: draftId })
      .then(result => {
        if (!active) return;
        if ('code' in result) {
          setLookup({ claim: null, identity, origin: null, status: 'error' });
          return;
        }
        setLookup({
          claim: result.claim,
          identity,
          origin: result.claim ? 'background_lookup' : null,
          status: result.claim ? 'found' : 'not_found',
        });
      })
      .catch(() => {
        if (active) setLookup({ claim: null, identity, origin: null, status: 'error' });
      });
    return () => {
      active = false;
    };
  }, [draftId, identity]);

  function submit() {
    if (!eligible || !draftId || !draftVersion || !identity || submitting.current) return;
    if (current.status === 'checking' || current.status === 'found') return;
    if (failure?.identity === identity && failure.needsReload) return;
    submitting.current = true;
    setFailure(null);
    startTransition(async () => {
      const action = startCriticalAction('saved_draft_submit');
      let submittedIdentity = identity;
      let settled: { id: string; version: number } | null = null;
      try {
        settled = options.prepareForContinuation
          ? await options.prepareForContinuation()
          : { id: draftId, version: draftVersion };
        if (
          !settled ||
          !isSavedDraftId(settled.id) ||
          !settled.version ||
          !isDraftContinuationCurrent(settled)
        ) {
          action.finish('rejected');
          options.onContinuationRejected?.(settled);
          setFailure({ identity, message: failedCopy });
          return;
        }
        submittedIdentity = `${settled.id.toLowerCase()}:${settled.version}`;
        const result = await createClaimFromSavedDraft({
          ...(claimStart ? { claimStart } : {}),
          id: settled.id,
          expectedVersion: settled.version,
          pageLocale,
        });
        if (result.success) {
          action.finish('success');
          setLookup({
            claim: { id: result.claimId, number: result.claimNumber },
            identity: submittedIdentity,
            origin: 'user_submit',
            status: 'found',
          });
          // Recorded success releases only this receipt's own lease; the draft stays editable.
          options.onContinuationRejected?.(settled);
        } else {
          action.finish('rejected');
          options.onContinuationRejected?.(settled);
          setFailure({ identity: submittedIdentity, message: failedCopy });
        }
      } catch (error) {
        const needsReload = isOutdatedServerAction(error);
        action.finish(needsReload ? 'stale_deployment' : 'unexpected');
        options.onContinuationRejected?.(settled);
        setFailure({
          identity: submittedIdentity,
          message: needsReload ? (outdatedCopy ?? unexpectedCopy) : unexpectedCopy,
          needsReload,
        });
      } finally {
        submitting.current = false;
      }
    });
  }

  return {
    claim: current.claim,
    failure: failure?.identity === identity ? failure.message : null,
    needsReload: failure?.identity === identity && Boolean(failure.needsReload),
    lookupStatus: current.status,
    origin: current.origin,
    pending,
    submit,
  };
}
