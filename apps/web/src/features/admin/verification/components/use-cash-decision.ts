import { useLocale } from 'next-intl';
import { toast } from 'sonner';
import { createClientUuidV4 } from '@/lib/client-request-id';
import { formatPilotDate } from '@/lib/utils/date';
import { verifyCashAttemptAction } from '../actions/verification';
import { lastDayReadFailed, membershipLastDay, verificationToastKey } from './approval-toast';

type Decision = 'approve' | 'reject' | 'needs_info';
type Intent = {
  attemptId: string;
  observedVersion: string;
  decision: Decision;
  note?: string;
  key?: string;
};

function definitiveFailure(code?: string) {
  return Boolean(code && code !== 'INTERNAL_SERVER_ERROR' && code !== 'SERVICE_UNAVAILABLE');
}

type Translate = (key: string, values?: Record<string, string>) => string;

function showDecisionToast(decision: Decision, result: object, t: Translate, locale: string) {
  const key = verificationToastKey(decision, result);
  const show =
    decision === 'approve' && key !== 'toasts.approve_success' ? toast.warning : toast.success;
  if (decision === 'approve' && lastDayReadFailed(result)) {
    return toast.warning(t(key), { description: t('toasts.membership_last_day_unread') });
  }
  const lastDay = decision === 'approve' ? membershipLastDay(result) : null;
  if (!lastDay) return show(t(key));
  // The sale is confirmed together with the day the new membership ends.
  const date = formatPilotDate(lastDay, locale, lastDay);
  return show(t(key), { description: t('toasts.membership_last_day', { date }) });
}

function showFailureToast(
  { code, error }: Readonly<{ code?: string; error?: string }>,
  t: (key: string) => string
) {
  if (code === 'CLOSED') toast.error(error);
  else toast.error(t(definitiveFailure(code) ? 'toasts.error' : 'toasts.unconfirmed'));
}

// One owner per tab for the queue, the list and the drawer: a request without an answer is known to
// all of them, so the same version never gets a second, different request.
const outstanding = new Map<string, Intent>();
const sending = new Set<string>();
// The key belongs to the content: the same question about the same version always carries the same
// key, also when another note was tried in between.
const keys = new Map<string, string>();

function questionKey(attemptId: string, observedVersion: string, note?: string) {
  const content = JSON.stringify([attemptId, observedVersion, note]);
  const key = keys.get(content) ?? createClientUuidV4();
  keys.set(content, key);
  return key;
}

export function resetCashDecisionsForTest() {
  outstanding.clear();
  sending.clear();
  keys.clear();
}

// Keep the submitted preimage until a definitive answer. Editing an uncertain
// submission forces a refresh, never a second key against the same stale view.
// A question asked about a newer version is a new request: repeating the old one would
// be answered from its receipt and leave the version on screen undecided.
// `refresh` gets the payment its answer belongs to, which may no longer be the one on screen.
export function useCashDecision(t: Translate, refresh: (attemptId: string) => void) {
  const locale = useLocale();
  return async (
    attemptId: string,
    observedVersion: string | undefined,
    decision: Decision,
    note?: string
  ) => {
    if (sending.has(attemptId)) return false;
    const kept = outstanding.get(attemptId);
    const prior = kept?.observedVersion === observedVersion ? kept : undefined;
    if (!observedVersion || (prior && (prior.note !== note || prior.decision !== decision))) {
      outstanding.delete(attemptId);
      refresh(attemptId);
      toast.error(t('toasts.error'));
      return false;
    }
    const intent = prior ?? {
      attemptId,
      observedVersion,
      decision,
      note,
      ...(decision === 'needs_info' ? { key: questionKey(attemptId, observedVersion, note) } : {}),
    };
    outstanding.set(attemptId, intent);
    sending.add(attemptId);
    try {
      const result = await verifyCashAttemptAction(intent);
      if (!result.success) {
        if (definitiveFailure(result.code)) {
          outstanding.delete(attemptId);
          if (result.code === 'CONFLICT') refresh(attemptId);
        }
        showFailureToast(result, t);
        return false;
      }
      if (!result.data) {
        toast.error(t('toasts.error'));
        return false;
      }
      outstanding.delete(attemptId);
      showDecisionToast(decision, result.data, t, locale);
      refresh(attemptId);
      return true;
    } catch {
      // No answer: the decision may be saved. The kept request makes a repeat safe.
      toast.error(t('toasts.unconfirmed'));
      return false;
    } finally {
      sending.delete(attemptId);
    }
  };
}
