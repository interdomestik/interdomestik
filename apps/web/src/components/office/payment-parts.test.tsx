import { OfficeDecisionDialog } from '@/components/ops/OfficeDecisionDialog';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Button, Status } from '@interdomestik/ui';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { FormPanel } from './form-panel';
import { KpiStrip } from './kpi-strip';

it('shows the KPI values in order and marks the leading count', () => {
  render(
    <KpiStrip
      testId="counts"
      items={[
        { label: 'Pending', value: 8, lead: true },
        { label: 'Approved', value: 0 },
      ]}
    />
  );
  const counts = screen.getByTestId('counts');
  expect(
    within(counts)
      .getAllByRole('term')
      .map(term => term.textContent)
  ).toEqual(['Pending', 'Approved']);
  expect(
    within(counts)
      .getAllByRole('definition')
      .map(value => value.textContent)
  ).toEqual(['8', '0']);
  expect(within(counts).getByText('Pending').parentElement).toHaveAttribute('data-lead');
});

it.each([
  ['done', 'Approved'],
  ['failed', 'Refused'],
] as const)('keeps the word and decorative mark for the %s pill', (tone, word) => {
  render(
    <Status tone={tone} data-testid="pill">
      {word}
    </Status>
  );
  const pill = screen.getByTestId('pill');
  expect(pill).toHaveTextContent(word);
  expect(pill).toHaveAttribute('data-tone', tone);
  expect(pill.firstElementChild).toHaveAttribute('aria-hidden', 'true');
});

it('keeps form fields and actions after the confirmation summary', () => {
  render(
    <FormPanel summary={<p>Payment amount</p>} actions={<Button>Confirm</Button>}>
      <label htmlFor="note">Note</label>
      <textarea id="note" required />
    </FormPanel>
  );
  const summary = screen.getByText('Payment amount');
  const note = screen.getByRole('textbox', { name: 'Note' });
  const confirm = screen.getByRole('button', { name: 'Confirm' });
  expect(note).toBeRequired();
  expect(summary.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(note.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

function Decision({ onConfirm }: Readonly<{ onConfirm: () => void }>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open decision</Button>
      <OfficeDecisionDialog
        appearance="office"
        title="Refuse payment"
        description="The reason is sent to the agent."
        cancelLabel="Cancel"
        confirmLabel="Refuse"
        confirmTestId="confirm-refusal"
        destructive
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={onConfirm}
      />
    </>
  );
}

it('uses the destructive button and returns focus through the existing dialog', async () => {
  const onConfirm = vi.fn();
  render(<Decision onConfirm={onConfirm} />);
  const trigger = screen.getByRole('button', { name: 'Open decision' });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'Refuse payment' });
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  expect(dialog).toHaveAccessibleDescription('The reason is sent to the agent.');
  expect(dialog).toHaveAttribute('data-office-standard');
  expect(cancel).toHaveFocus();
  const confirm = within(dialog).getByRole('button', { name: 'Refuse' });
  expect(confirm).toHaveAttribute('data-variant', 'destructive');
  fireEvent.click(confirm);
  expect(onConfirm).toHaveBeenCalledOnce();
  fireEvent.click(cancel);
  expect(await screen.findByRole('button', { name: 'Open decision' })).toHaveFocus();
});
