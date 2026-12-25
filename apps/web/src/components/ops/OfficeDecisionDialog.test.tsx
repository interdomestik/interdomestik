import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { OfficeDecisionDialog } from './OfficeDecisionDialog';

vi.mock('@interdomestik/ui', async importOriginal => {
  const ui = await importOriginal<typeof import('@interdomestik/ui')>();
  return {
    ...ui,
    // Keep the content mounted as Radix does during the exit animation.
    Dialog: ({ children }: { children: ReactNode }) => <>{children}</>,
    DialogContent: ({ children }: { children: ReactNode }) => <>{children}</>,
    DialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
    DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  };
});

it('keeps confirmation disabled while a successful dialog is still mounted during exit', () => {
  const confirm = vi.fn();
  const dialog = (open: boolean, pending: boolean) => (
    <OfficeDecisionDialog
      open={open}
      pending={pending}
      onConfirm={confirm}
      onClose={vi.fn()}
      title="Approve payment"
      description="Confirm the payment."
      cancelLabel="Cancel"
      confirmLabel="Approve"
      confirmTestId="decision-confirm"
    />
  );
  const { rerender } = render(dialog(true, false));
  const button = screen.getByRole('button', { name: 'Approve' });
  fireEvent.click(button);
  rerender(dialog(true, true));
  expect(button).toBeDisabled();

  rerender(dialog(false, false));
  expect(button).toBeInTheDocument();
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(confirm).toHaveBeenCalledOnce();
});
