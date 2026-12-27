import formStyles from '@/components/office/form-panel.module.css';
import type { CashVerificationRequestDTO } from '../server/types';
import { PaymentIdentity } from './v2/VerificationRowCells';
import { FormPanel } from '@/components/office/form-panel';
import { OfficeDecisionDialog } from '@/components/ops/OfficeDecisionDialog';
import { Button, Label, Textarea } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';

interface VerificationActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pendingDecision: 'approve' | 'reject' | 'needs_info' | null;
  note: string;
  onNoteChange: (note: string) => void;
  onSubmit: () => void;
  attempt?: ReactNode;
  isSubmitting?: boolean;
}

export function VerificationActionDialog({
  open,
  onOpenChange,
  pendingDecision,
  note,
  onNoteChange,
  onSubmit,
  attempt,
  isSubmitting,
}: VerificationActionDialogProps) {
  const t = useTranslations('admin.leads');
  const approve = pendingDecision === 'approve';
  const reject = pendingDecision === 'reject';
  let title = t('dialogs.needs_info_title');
  if (approve) title = t('actions.approve');
  if (reject) title = t('actions.reject');
  const confirmLabel = approve || reject ? title : t('actions.submit');

  return (
    <OfficeDecisionDialog
      open={open}
      onClose={() => onOpenChange(false)}
      onConfirm={onSubmit}
      title={title}
      description={t(`dialogs.${pendingDecision ?? 'needs_info'}_consequence`)}
      cancelLabel={t('actions.cancel')}
      confirmLabel={confirmLabel}
      confirmTestId="verification-action-submit"
      pending={isSubmitting}
      destructive={reject}
      appearance="office"
    >
      <FormPanel summary={attempt}>
        {!approve && (
          <VerificationNoteField
            decision={reject ? 'reject' : 'needs_info'}
            note={note}
            onNoteChange={onNoteChange}
            pending={isSubmitting}
            testId="verification-action-note"
          />
        )}
      </FormPanel>
    </OfficeDecisionDialog>
  );
}

export function VerificationNoteField({
  decision,
  note,
  onNoteChange,
  pending,
  testId,
  children,
}: Readonly<{
  decision: 'reject' | 'needs_info';
  note: string;
  onNoteChange: (note: string) => void;
  pending?: boolean;
  testId?: string;
  /** The buttons of a confirmation that stands in the page stay beside their field. */
  children?: ReactNode;
}>) {
  const t = useTranslations('admin.leads');
  const noteId = useId();
  const hintId = `${noteId}-hint`;
  return (
    <div className="space-y-2">
      <Label htmlFor={noteId}>{t('labels.note')}</Label>
      <p id={hintId} className="text-sm text-muted-foreground">
        {t(`dialogs.${decision}_description`)}
      </p>
      <Textarea
        id={noteId}
        aria-describedby={hintId}
        required
        value={note}
        onChange={e => onNoteChange(e.target.value)}
        placeholder={decision === 'needs_info' ? t('placeholders.needs_info_note') : undefined}
        data-testid={testId}
        disabled={pending}
      />
      {children}
    </div>
  );
}

export function VerificationNoteConfirmation({
  request,
  decision,
  note,
  onNoteChange,
  pending,
  onCancel,
  onConfirm,
}: Readonly<{
  request: CashVerificationRequestDTO;
  decision: 'reject' | 'needs_info';
  note: string;
  onNoteChange: (note: string) => void;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  const t = useTranslations('admin.leads');
  return (
    <FormPanel summary={<PaymentIdentity request={request} />}>
      <p>{t(`dialogs.${decision}_consequence`)}</p>
      <VerificationNoteField
        decision={decision}
        note={note}
        onNoteChange={onNoteChange}
        pending={pending}
      >
        <div className={formStyles.actions}>
          <Button variant="outline" disabled={pending} onClick={onCancel}>
            {t('actions.cancel')}
          </Button>
          <Button
            variant={decision === 'reject' ? 'destructive' : 'default'}
            disabled={pending}
            onClick={onConfirm}
          >
            {t(decision === 'reject' ? 'actions.reject' : 'actions.submit')}
          </Button>
        </div>
      </VerificationNoteField>
    </FormPanel>
  );
}
