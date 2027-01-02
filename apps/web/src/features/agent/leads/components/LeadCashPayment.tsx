'use client';

import { startPaymentAction } from '@/actions/leads/payment';
import { listSaleOffers } from '@/actions/membership-billing/sale-offers';
import { formatMinorCurrency } from '@/lib/utils/currency';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@interdomestik/ui';
import type { StartPaymentInput } from '@interdomestik/domain-leads/payment';
import { DollarSign } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { newLeadRequestKey } from './lead-request-key';

type OfferList = NonNullable<
  Extract<Awaited<ReturnType<typeof listSaleOffers>>, { success: true }>['data']
>;
type Plan = OfferList[number];
type Accepted = { input: StartPaymentInput; plan: Plan };

type PaymentState =
  | { kind: 'idle' | 'loading' | 'read_failed' | 'offer_stale' | 'refused' | 'closed' }
  | { kind: 'ready'; offers: OfferList; selectedId: string }
  | { kind: 'submitting' | 'result_unconfirmed'; accepted: Accepted };

const staleCodes = new Set(['stale_offer', 'stale_rate', 'rate_unavailable']);
const refusedCodes = new Set([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'MISSING_TENANT',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'already_covered',
  'invalid',
  'conflict',
]);

function paymentFailure(code: string | undefined, accepted: Accepted): PaymentState {
  if (code === 'CLOSED') return { kind: 'closed' };
  if (code && staleCodes.has(code)) return { kind: 'offer_stale' };
  if (code && refusedCodes.has(code)) return { kind: 'refused' };
  return { kind: 'result_unconfirmed', accepted };
}

function CashPaymentFeedback({ state }: Readonly<{ state: PaymentState }>) {
  const common = useTranslations('common');
  const pricing = useTranslations('pricing');
  const lead = useTranslations('agent.leads_pro');
  switch (state.kind) {
    case 'loading':
      return <output className="block">{common('loading')}</output>;
    case 'ready':
      return state.offers.length === 0 ? (
        <output className="block">{common('no_results')}</output>
      ) : null;
    case 'offer_stale':
      return (
        <output className="block" data-state="offer_stale">
          {lead('cash_payment.offer_stale')}
        </output>
      );
    case 'result_unconfirmed':
      return (
        <output className="block" data-state="result_unconfirmed">
          {lead('cash_payment.result_unconfirmed')}
        </output>
      );
    case 'read_failed':
      return <output className="block">{common('officeList.readFailed')}</output>;
    case 'refused':
      return <output className="block">{lead('toasts.action_failed')}</output>;
    case 'closed':
      return <output className="block">{pricing('CLOSED')}</output>;
    default:
      return null;
  }
}

export function LeadCashPayment({
  leadId,
  disabled,
  onUpdate,
}: Readonly<{ leadId: string; disabled?: boolean; onUpdate?: () => void }>) {
  const t = useTranslations('agent.leads_pro');
  const common = useTranslations('common');
  const pricing = useTranslations('pricing');
  const planFields = useTranslations('agent-members.members.register.form');
  const locale = useLocale();
  const selectId = useId();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<PaymentState>({ kind: 'idle' });
  const latestRead = useRef(0);

  async function loadOffers() {
    const read = ++latestRead.current;
    setState({ kind: 'loading' });
    const result = await listSaleOffers({}).catch(() => null);
    if (read !== latestRead.current) return;
    if (result?.success && result.data) {
      // Only an offer whose market has a collection currency can be paid in cash.
      const offers = result.data.filter(({ offer }) => offer.collectionCurrency !== null);
      setState({ kind: 'ready', offers, selectedId: '' });
    } else {
      const stale = result?.success === false && staleCodes.has(result.code ?? '');
      setState({ kind: stale ? 'offer_stale' : 'read_failed' });
    }
  }

  function changeOpen(next: boolean) {
    if (!next && state.kind === 'submitting') return;
    setOpen(next);
    if (next && state.kind !== 'result_unconfirmed') void loadOffers();
  }

  async function submit(accepted: Accepted) {
    setState({ kind: 'submitting', accepted });
    try {
      const result = await startPaymentAction(accepted.input);
      if (!result.success) {
        setState(paymentFailure(result.code, accepted));
        return;
      }
      // A success without the stored payment leaves the result open.
      if (!result.data || !('attemptId' in result.data)) {
        setState(paymentFailure(undefined, accepted));
        return;
      }
    } catch {
      setState({ kind: 'result_unconfirmed', accepted });
      return;
    }
    setState({ kind: 'idle' });
    setOpen(false);
    toast.success(t('toasts.payment_requested'));
    onUpdate?.();
  }

  const plan =
    state.kind === 'ready'
      ? state.offers.find(offer => offer.planId === state.selectedId)
      : undefined;
  const reviewed = 'accepted' in state ? state.accepted.plan : plan;

  function confirm() {
    if (state.kind === 'result_unconfirmed') {
      void submit(state.accepted);
    } else if (plan?.offer.collectionCurrency) {
      const { planVersionId, termsVersion, rateId, amountMkdMinor, collectionCurrency } =
        plan.offer;
      void submit({
        plan,
        input: {
          leadId,
          planVersionId,
          termsVersion,
          rateId,
          amountMkdMinor,
          collectionCurrency,
          channel: 'cash',
          operationKey: newLeadRequestKey(),
        },
      });
    }
  }

  const isSubmitting = state.kind === 'submitting';
  const retryRead = state.kind === 'offer_stale' || state.kind === 'read_failed';
  function planName({ tier }: Plan) {
    return pricing(tier === 'basic' ? 'basic.name' : 'standard.name');
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={disabled}
          data-testid="pay-cash-button"
        >
          <DollarSign className="h-4 w-4" aria-hidden="true" />
          {t('actions.pay_cash')}
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto"
        closeLabel={common('cancel')}
        data-testid="lead-cash-confirmation"
      >
        <DialogTitle>{t('actions.pay_cash')}</DialogTitle>
        <CashPaymentFeedback state={state} />
        {state.kind === 'ready' && state.offers.length > 0 && (
          <div className="grid gap-2">
            <label htmlFor={selectId}>{planFields('plan')}</label>
            <select
              id={selectId}
              className="min-h-11 w-full rounded-md border bg-background px-3"
              value={state.selectedId}
              onChange={event => setState({ ...state, selectedId: event.target.value })}
            >
              <option value="" disabled>
                {planFields('select_plan')}
              </option>
              {state.offers.map(option => (
                <option key={option.planId} value={option.planId}>
                  {planName(option)} ·{' '}
                  {formatMinorCurrency(
                    option.offer.listPriceMinor,
                    option.offer.priceCurrency,
                    locale
                  )}
                </option>
              ))}
            </select>
          </div>
        )}
        {reviewed && (
          <p aria-live="polite">
            {planName(reviewed)} ·{' '}
            {formatMinorCurrency(
              reviewed.offer.listPriceMinor,
              reviewed.offer.priceCurrency,
              locale
            )}
            {reviewed.offer.collectionCurrency === 'MKD' &&
              ` / ${formatMinorCurrency(reviewed.offer.amountMkdMinor, 'MKD', locale)}`}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={isSubmitting}
            onClick={() => changeOpen(false)}
          >
            {common('cancel')}
          </Button>
          {retryRead && (
            <Button type="button" className="min-h-11" onClick={() => void loadOffers()}>
              {common('officeList.retry')}
            </Button>
          )}
          {(plan || isSubmitting || state.kind === 'result_unconfirmed') && (
            <Button type="button" className="min-h-11" disabled={isSubmitting} onClick={confirm}>
              {isSubmitting && common('processing')}
              {state.kind === 'result_unconfirmed' && common('officeList.retry')}
              {plan && t('actions.pay_cash')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
