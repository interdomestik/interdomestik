import { OfficeDecisionDialog } from '@/components/ops/OfficeDecisionDialog';
import { Label, Textarea } from '@interdomestik/ui';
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
  const noteId = useId();
  const noteHintId = `${noteId}-hint`;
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
    >
      {attempt}
      {!approve && (
        <div className="space-y-2 py-4">
          <Label htmlFor={noteId}>{t('labels.note')}</Label>
          <p id={noteHintId} className="text-sm text-muted-foreground">
            {t(reject ? 'dialogs.reject_description' : 'dialogs.needs_info_description')}
          </p>
          <Textarea
            id={noteId}
            aria-describedby={noteHintId}
            required
            value={note}
            onChange={e => onNoteChange(e.target.value)}
            placeholder={reject ? undefined : t('placeholders.needs_info_note')}
            data-testid="verification-action-note"
            disabled={isSubmitting}
          />
        </div>
      )}
    </OfficeDecisionDialog>
  );
}
