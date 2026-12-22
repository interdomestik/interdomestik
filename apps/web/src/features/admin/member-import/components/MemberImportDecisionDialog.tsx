'use client';

import { Facts } from '@/components/membership/member-import-card';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Label,
} from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useRef, type Dispatch } from 'react';
import { REASONS } from '../review/review-contract';
import type { DialogView, Event } from '../review/review-state';
import { useReviewText } from './use-review-text';

type Props = Readonly<{
  view: DialogView;
  /** After focus or resume the content waits for the fresh lists, like the page behind it. */
  concealed: boolean;
  dispatch: Dispatch<Event>;
}>;

const HIDDEN = { visibility: 'hidden' } as const;

/**
 * Confirms one approval or one return with its reason. Cancel has the first focus. From the
 * dispatch until its answer nothing closes the dialog; the reducer refuses it.
 */
export function MemberImportDecisionDialog({ view, concealed, dispatch }: Props) {
  const t = useTranslations('sponsors.memberImportReview');
  const shared = useTranslations('sponsors.memberImportStaff');
  const text = useReviewText();
  const cancel = useRef<HTMLButtonElement>(null);
  const reasonId = useId();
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
        aria-busy={sending || concealed}
        onOpenAutoFocus={event => {
          event.preventDefault();
          cancel.current?.focus();
        }}
        className="block max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl bg-card p-4 md:p-6 [&>button:last-child]:right-2 [&>button:last-child]:top-2 [&>button:last-child]:grid [&>button:last-child]:w-11 [&>button:last-child]:place-items-center"
      >
        {concealed && <p className="absolute inset-x-12 top-6">{t('refreshing')}</p>}
        <div style={concealed ? HIDDEN : undefined} className="space-y-4 [overflow-wrap:anywhere]">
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
            <div className="space-y-2">
              <Label htmlFor={reasonId}>{t('dialog.reason')}</Label>
              <select
                id={reasonId}
                className="w-full border border-input bg-card px-3 py-2"
                value={draft.reason ?? ''}
                required
                disabled={sending}
                onChange={event =>
                  dispatch({
                    type: 'reason',
                    reason: REASONS.find(reason => reason === event.target.value) ?? null,
                  })
                }
              >
                <option value="">{t('dialog.chooseReason')}</option>
                {REASONS.map(reason => (
                  <option key={reason} value={reason}>
                    {text.reason(reason)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-3">
            {/* While sending it keeps the focus, so it is not disabled for the browser. */}
            <Button
              type="button"
              data-testid="import-review-confirm"
              disabled={incomplete}
              aria-disabled={sending || undefined}
              onClick={() => dispatch({ type: 'confirm' })}
            >
              {sending ? t('dialog.sending') : confirm}
            </Button>
            <Button
              ref={cancel}
              type="button"
              variant="outline"
              data-testid="import-review-cancel"
              disabled={sending}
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
