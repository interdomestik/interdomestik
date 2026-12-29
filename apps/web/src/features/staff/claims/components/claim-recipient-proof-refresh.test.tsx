import {
  destination,
  fillDispatch,
  form,
  list,
  mocks,
  proof,
  registry,
  saved,
} from './claim-recipient-proof.test-support';
import { copy, set, submit } from './claim-case-register.test-support';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { claimId, occurredAt, outbound } from './claim-case-register.test-fixture';

it('announces a failed read without state and retries only that read', async () => {
  mocks.read.mockRejectedValueOnce(new Error('Read failed'));
  render(registry(list()));
  submit(proof.title);
  const panel = within(screen.getByTestId('recipient-proof'));
  expect(await panel.findByRole('alert')).toHaveTextContent(copy.feedback.readFailed);
  expect(panel.queryByTestId('recipient-proof-state')).not.toBeInTheDocument();
  fireEvent.click(panel.getByRole('button', { name: copy.feedback.retry }));
  expect(await panel.findByText(destination)).toBeVisible();
  expect(mocks.read).toHaveBeenCalledTimes(2);
  expect(mocks.dispatch).not.toHaveBeenCalled();
});

it('uses the ordinary empty state for legacy entries and clears a waiting read when write access is lost', async () => {
  mocks.read.mockResolvedValueOnce({
    success: true,
    data: { state: 'unknown', correspondenceId: outbound.id },
  });
  const view = render(registry(list(true, [outbound, { ...outbound, id: 'contact-b' }])));
  fireEvent.click(screen.getAllByRole('button', { name: proof.title })[0]);
  expect(await screen.findByText(copy.notRecorded)).toBeVisible();
  let finishRead!: (result: object) => void;
  const pendingRead = new Promise<object>(resolve => {
    finishRead = resolve;
  });
  mocks.read.mockReturnValueOnce(pendingRead);
  submit(proof.title);
  expect(screen.getByText(copy.feedback.loading)).toBeVisible();
  view.rerender(registry(list(false)));
  await act(() => {
    finishRead({ success: true, data: saved });
    return Promise.resolve();
  });
  expect(screen.queryByTestId('recipient-proof')).not.toBeInTheDocument();
  expect(screen.queryByText(destination)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: proof.title })).not.toBeInTheDocument();
});

it('keeps the first panel and read when the saved entry arrives late', async () => {
  const view = render(
    registry(
      <>
        {list(true, [])}
        {form()}
      </>
    )
  );
  fillDispatch(true);
  submit(copy.entry.record);
  const panel = await screen.findByTestId('recipient-proof');
  await within(panel).findByText(destination);

  view.rerender(
    registry(
      <>
        {list()}
        {form()}
      </>
    )
  );

  const entry = screen.getByTestId('staff-correspondence-entry');
  expect(within(entry).getByTestId('recipient-proof')).toBe(panel);
  expect(screen.getAllByTestId('recipient-proof')).toHaveLength(1);
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith({ claimId, correspondenceId: outbound.id });
});

it('retains an open, typed editor across refreshes and pages', async () => {
  const newerEntry = { ...outbound, id: 'contact-b', occurredAt };
  const view = render(
    registry(
      <>
        {list(true, [newerEntry])}
        {form()}
      </>
    )
  );
  fillDispatch(true);
  submit(copy.entry.record);
  const panel = await screen.findByTestId('recipient-proof');
  await within(panel).findByText(destination);
  submit(proof.addObservation);
  const draft = 'Draft typed during refresh';
  set(proof.attestation, draft);

  view.rerender(
    registry(
      <>
        {list(true, [newerEntry, outbound])}
        {form()}
      </>
    )
  );
  expect(within(panel).getByLabelText(proof.attestation)).toHaveValue(draft);
  view.rerender(
    registry(
      <>
        {list(true, [newerEntry])}
        {form()}
      </>
    )
  );
  expect(screen.getByTestId('recipient-proof')).toBe(panel);
  expect(within(panel).getByLabelText(proof.attestation)).toHaveValue(draft);
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith({ claimId, correspondenceId: outbound.id });

  view.rerender(
    registry(
      <>
        {list(true, [newerEntry, outbound])}
        {form()}
      </>,
      'another-case-or-account'
    )
  );
  expect(screen.queryByTestId('recipient-proof')).not.toBeInTheDocument();
  expect(screen.queryByLabelText(proof.attestation)).not.toBeInTheDocument();
  expect(mocks.read).toHaveBeenCalledTimes(1);
});
