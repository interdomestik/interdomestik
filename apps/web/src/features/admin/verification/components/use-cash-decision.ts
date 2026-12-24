import { useLocale } from 'next-intl';
import { useRef } from 'react';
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

// Keep the submitted preimage until a definitive answer. Editing an uncertain
// submission forces a refresh, never a second key against the same stale view.
export function useCashDecision(t: Translate, refresh: () => void) {
  const locale = useLocale();
  const outstanding = useRef(new Map<string, Intent>());
  const busy = useRef(false);
  return async (
    attemptId: string,
    observedVersion: string | undefined,
    decision: Decision,
    note?: string
  ) => {
    if (busy.current) return false;
    const prior = outstanding.current.get(attemptId);
    if (!observedVersion || (prior && (prior.note !== note || prior.decision !== decision))) {
      outstanding.current.delete(attemptId);
      refresh();
      toast.error(t('toasts.error'));
      return false;
    }
    const intent = prior ?? {
      attemptId,
      observedVersion,
      decision,
      note,
      ...(decision === 'needs_info' ? { key: createClientUuidV4() } : {}),
    };
    outstanding.current.set(attemptId, intent);
    busy.current = true;
    try {
      const result = await verifyCashAttemptAction(intent);
      if (!result.success) {
        if (definitiveFailure(result.code)) {
          outstanding.current.delete(attemptId);
          if (result.code === 'CONFLICT') refresh();
        }
        toast.error(result.code === 'CLOSED' ? result.error : t('toasts.error'));
        return false;
      }
      if (!result.data) {
        toast.error(t('toasts.error'));
        return false;
      }
      outstanding.current.delete(attemptId);
      showDecisionToast(decision, result.data, t, locale);
      refresh();
      return true;
    } catch {
      toast.error(t('toasts.error'));
      return false;
    } finally {
      busy.current = false;
    }
  };
}
