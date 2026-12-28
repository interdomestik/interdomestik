'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@interdomestik/ui';
import { useRef, type ReactNode } from 'react';
import { OFFICE_FORM } from '@/components/office/office-form';
import styles from '@/components/office/form-panel.module.css';
import { returnFocus } from './focus-after-removal';

export function OfficeDecisionDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  cancelLabel,
  confirmLabel,
  pending,
  children,
  confirmTestId,
  destructive,
  appearance,
}: Readonly<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  cancelLabel: string;
  confirmLabel: string;
  pending?: boolean;
  children?: ReactNode;
  confirmTestId: string;
  destructive?: boolean;
  appearance?: 'office';
}>) {
  const origin = useRef<HTMLElement | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const inactive = !open || pending;

  return (
    <Dialog open={open} onOpenChange={next => !next && !inactive && onClose()}>
      <DialogContent
        {...(appearance === 'office' ? OFFICE_FORM : undefined)}
        className={`max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto p-4 [overflow-wrap:anywhere] sm:p-6 [&>button]:hidden ${appearance === 'office' ? styles.dialog : ''}`}
        onOpenAutoFocus={event => {
          origin.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          event.preventDefault();
          cancel.current?.focus();
        }}
        onCloseAutoFocus={event => {
          if (!origin.current || origin.current === document.body) return;
          event.preventDefault();
          returnFocus(origin.current);
        }}
      >
        <DialogHeader className={appearance === 'office' ? styles.heading : undefined}>
          <DialogTitle className={appearance === 'office' ? styles.title : undefined}>
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter
          className={`gap-2 sm:space-x-0 ${appearance === 'office' ? styles.footer : ''}`}
        >
          <Button
            ref={cancel}
            type="button"
            variant="outline"
            className="h-auto min-h-11 whitespace-normal"
            disabled={inactive}
            onClick={onClose}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            className="h-auto min-h-11 whitespace-normal"
            variant={destructive ? 'destructive' : 'default'}
            data-testid={confirmTestId}
            disabled={inactive}
            aria-busy={pending}
            onClick={() => {
              if (!inactive) onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
