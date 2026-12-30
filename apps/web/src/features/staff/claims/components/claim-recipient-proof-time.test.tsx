import {
  fillDispatch,
  form,
  list,
  mocks,
  observed,
  proof,
  registry,
  saved,
} from './claim-recipient-proof.test-support';
import { copy, set, submit } from './claim-case-register.test-support';
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';

it.each(['49', '49.125'])(
  'starts a correction with the exact stored instant (:%s)',
  async seconds => {
    const eventAt = `2026-01-02T14:30:${seconds}Z`;
    mocks.read.mockResolvedValue({
      success: true,
      data: {
        ...saved,
        occurredAt: eventAt,
        state: 'delivered',
        observations: [{ ...observed, eventAt }],
      },
    });
    mocks.correct.mockImplementation(({ eventAt: proposed }) =>
      Promise.resolve(
        Date.parse(proposed) < Date.parse(eventAt)
          ? { success: false, code: 'invalid', error: '' }
          : { success: true, data: { observationId: 'correction-a' } }
      )
    );
    render(
      registry(
        <>
          {list(true, [])}
          {form()}
        </>
      )
    );
    fillDispatch(true);
    submit(copy.entry.record);
    const panel = within(await screen.findByTestId('recipient-proof'));
    const displayed = await panel.findAllByText(/\(14:30[\d:.]* UTC\)/);
    expect(displayed).toHaveLength(2);
    const clock = displayed[1].textContent?.match(/\(([\d:.]+) UTC\)/)?.[1];
    expect(clock).toBe(`14:30:${seconds}`);
    submit(proof.correct);
    // Nothing is typed here: a browser offers whole minutes only, so the field starts with the instant.
    const field = screen.getByLabelText<HTMLInputElement>(proof.eventAt);
    expect(new Date(`${field.value}Z`).toISOString()).toBe(new Date(eventAt).toISOString());
    set(proof.reason, 'Verified time on the receipt');
    submit(proof.saveObservation);
    expect(await panel.findByText(copy.feedback.saved)).toBeVisible();
    expect(mocks.correct).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ eventAt: new Date(eventAt).toISOString() })
    );
  }
);
