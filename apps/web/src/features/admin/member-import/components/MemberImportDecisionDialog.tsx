'use client';

import { Facts } from '@/components/membership/member-import-card';
import { ImportRetryCard } from '@/components/membership/member-import-retry-card';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useRef, type Dispatch } from 'react';
import { REASONS } from '../review/review-contract';
import type { DialogView, Event } from '../review/review-state';
import { useReviewText } from './use-review-text';

type Props = Readonly<{
  view: DialogView;
  dispatch: Dispatch<Event>;
  asking?: boolean;
  notice?: boolean;
  checkingDecision?: boolean;
}>;

// The shared layer has no confirm dialog in the form of the prototype yet: a sheet at the foot of a
// phone, a box with the sheet's corner on a computer.
const PLACE = [
  'block p-5 [&&]:rounded-[var(--radius-sheet)]',
  'max-[899px]:bottom-0 max-[899px]:top-auto max-[899px]:max-w-none max-[899px]:translate-y-0',
  'max-[899px]:[&&]:w-full max-[899px]:[&&]:rounded-b-none',
  'max-[899px]:pb-[max(1.25rem,env(safe-area-inset-bottom))] min-[900px]:p-6',
].join(' ');

/**
 * Confirms one approval or one return with its reason. Cancel has the first focus. From the
 * dispatch until its answer nothing closes the dialog; the reducer refuses it.
 */
export function MemberImportDecisionDialog({
  view,
  dispatch,
  asking = false,
  notice = false,
  checkingDecision = false,
}: Props) {
  const t = useTranslations('sponsors.memberImportReview');
  const shared = useTranslations('sponsors.memberImportStaff');
  const text = useReviewText();
  const cancel = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const { item, draft, sending } = view;
  const returning = draft.choice === 'rejected';
  const confirm = returning ? t('dialog.confirmReturn') : t('dialog.confirmApprove');
  const incomplete = returning && draft.reason === null;
  const close = () => dispatch({ type: 'dismiss' });
  return (
    <Dialog open onOpenChange={open => !open && close()}>
      <DialogContent
        data-wp18-theme="review"
        data-testid="import-review-dialog"
        closeLabel={t('dialog.close')}
        aria-busy={sending || asking}
        onOpenAutoFocus={event => {
          event.preventDefault();
          cancel.current?.focus();
        }}
        className={PLACE}
      >
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 [overflow-wrap:anywhere]">
          <DialogTitle className="pr-12">
            {t(returning ? 'dialog.return' : 'dialog.approve')}
          </DialogTitle>
          <DialogDescription className="text-base text-foreground">
            {returning ? shared('rejectedHelp') : t('dialog.approveText')}
          </DialogDescription>
          <Facts
            items={[
              { label: shared('history.target'), value: text.target(item.label) },
              { label: shared('history.rows'), value: text.number(item.rowCount) },
            ]}
          />
          {returning && (
            // Full sentences that wrap. A native select cuts them off on a narrow screen.
            <fieldset aria-describedby={hintId} disabled={sending}>
              <legend className="font-semibold">{t('dialog.reason')}</legend>
              <p id={hintId} className="type-small">
                {t('dialog.chooseReason')}
              </p>
              <div className="divide-y">
                {REASONS.map(reason => (
                  <label
                    key={reason}
                    className="flex min-h-[3.25rem] cursor-pointer items-center gap-3 py-2"
                  >
                    <input
                      type="radio"
                      name={hintId}
                      value={reason}
                      checked={draft.reason === reason}
                      onChange={() => dispatch({ type: 'reason', reason })}
                      className="size-6 shrink-0 accent-[hsl(var(--primary))]"
                    />
                    <span>{text.reason(reason)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <p aria-live="polite" aria-atomic="true" className="sr-only">
            {notice ? t('loadError') : ''}
          </p>
          {notice && (
            <ImportRetryCard testId="import-review-dialog-notice" title={t('loadError')} beside />
          )}
          <div className="grid gap-3">
            {/* While sending it keeps the focus, so it is not disabled for the browser. */}
            <Button
              type="button"
              data-testid="import-review-confirm"
              disabled={incomplete || asking}
              aria-disabled={sending || undefined}
              onClick={() => {
                if (!sending) dispatch({ type: 'confirm' });
              }}
            >
              {sending ? t('dialog.sending') : confirm}
            </Button>
            <Button
              ref={cancel}
              type="button"
              variant="outline"
              data-testid="import-review-cancel"
              disabled={sending && !checkingDecision}
              onClick={close}
            >
              {t('dialog.cancel')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
