import { act, fireEvent, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mocks, pageTree, renderPage } from './_core.entry.shared.test-support';
import { applyDefaultMocks } from './_core.entry.test-support';
import {
  alerts,
  announced,
  deferred,
  DENIED,
  FAILED,
  inRow,
  mine,
  rows,
  second,
  STALE,
  version,
} from './handoff-outcomes.test-support';

const REFUSED = 'detail.public_response_refused';
const RESPONSE = 'detail.public_response_label';

function detail(publicResponseVersion: number, publicResponse: string) {
  return {
    contactPreference: 'phone',
    memberReply: { memberReply: null, memberReplyAt: null, memberReplyResponseVersion: null },
    publicResponse: { publicResponse, publicResponseAt: null, publicResponseVersion },
    source: 'member_help',
  };
}

const responseInput = (index: number) =>
  inRow(index).getByTestId('staff-support-handoff-public-response-input');

async function openDetail(index = 0) {
  await act(() => {
    fireEvent.click(inRow(index).getByTestId('staff-support-handoff-detail-toggle'));
  });
}

async function respond(text: string, index = 0) {
  fireEvent.change(responseInput(index), { target: { value: text } });
  await act(() => {
    fireEvent.submit(inRow(index).getByTestId('staff-support-handoff-public-response-form'));
  });
}

describe('support handoff response outcome', () => {
  beforeEach(() => {
    applyDefaultMocks(mocks);
    mocks.getQueue.mockResolvedValue([mine, second]);
    mocks.getSupportHandoffDetail.mockResolvedValue(detail(3, 'First answer'));
  });

  it('keeps the row and the typed text, and takes the current version, after a stale response', async () => {
    mocks.updateSupportHandoffPublicResponse.mockResolvedValue(STALE);
    await renderPage({ attention: 'needs_follow_up' });
    await openDetail();
    mocks.getSupportHandoffDetail.mockResolvedValue(detail(4, 'Answer from a colleague'));
    await respond('My typed answer');

    expect(rows()).toHaveLength(2);
    const section = inRow(0).getByTestId('staff-support-handoff-public-response-section');
    expect(within(section).getByText(REFUSED)).toBeVisible();
    expect(alerts()).toEqual([announced(mine.subject, RESPONSE, REFUSED)]);
    expect(section).toHaveTextContent('Answer from a colleague');
    expect(responseInput(0)).toHaveValue('My typed answer');
    expect(
      version(within(section).getByTestId('staff-support-handoff-public-response-form'))
    ).toHaveValue('4');

    mocks.updateSupportHandoffPublicResponse.mockResolvedValue({ success: true, data: {} });
    await respond('My typed answer');
    expect(
      mocks.updateSupportHandoffPublicResponse.mock.lastCall?.at(-1).get('expectedVersion')
    ).toBe('4');
    expect(rows()).toHaveLength(1);
  });

  it('shows a denied response even when the handoff can no longer be read', async () => {
    mocks.updateSupportHandoffPublicResponse.mockResolvedValue(DENIED);
    await renderPage({ attention: 'needs_follow_up' });
    await openDetail();
    mocks.getSupportHandoffDetail.mockResolvedValue(null);
    await respond('My typed answer');

    expect(rows()).toHaveLength(2);
    expect(inRow(0).getByText(REFUSED)).toBeVisible();
    expect(responseInput(0)).toHaveValue('My typed answer');
  });

  it('keeps the typed text when the outcome is unknown', async () => {
    mocks.updateSupportHandoffPublicResponse.mockRejectedValue(new Error('network'));
    await renderPage({ attention: 'needs_follow_up' });
    await openDetail();
    await respond('My typed answer');

    expect(rows()).toHaveLength(2);
    expect(inRow(0).getByRole('alert')).toHaveTextContent('detail.unavailable');
    expect(responseInput(0)).toHaveValue('My typed answer');
  });

  it.each([
    ['refusal', STALE, 2],
    ['success', { success: true, data: {} }, 1],
  ])('keeps a late %s on its own handoff after switching', async (_name, outcome, remaining) => {
    const late = deferred<unknown>();
    mocks.updateSupportHandoffPublicResponse.mockReturnValue(late.promise);
    await renderPage({ attention: 'needs_follow_up' });
    await openDetail(0);
    await respond('Text for the first', 0);
    await openDetail(0);
    await openDetail(1);
    fireEvent.change(responseInput(1), { target: { value: 'Text for the second' } });
    await act(() => {
      late.resolve(outcome);
    });

    expect(rows()).toHaveLength(remaining);
    const other = inRow(remaining - 1);
    expect(other.getByText('Second request')).toBeVisible();
    expect(responseInput(remaining - 1)).toHaveValue('Text for the second');
    expect(other.queryByRole('alert')).not.toBeInTheDocument();
    if (remaining === 1) return;
    await openDetail(0);
    expect(alerts()).toEqual([announced(mine.subject, RESPONSE, REFUSED)]);
    expect(inRow(0).getByText(REFUSED)).toBeVisible();
    expect(responseInput(0)).toHaveValue('Text for the first');
  });
});

describe('support handoff response outcome without its row', () => {
  it.each([
    ['refusal', STALE, REFUSED],
    ['unexpected failure', FAILED, 'actions.unconfirmed'],
  ])('shows a late %s', async (_name, answer, message) => {
    applyDefaultMocks(mocks);
    const late = deferred<unknown>();
    mocks.getQueue.mockResolvedValue([mine]);
    mocks.updateSupportHandoffPublicResponse.mockReturnValue(late.promise);
    const view = await renderPage();
    await openDetail();
    await respond('My typed answer');
    mocks.getQueue.mockResolvedValue([]);
    view.rerender(await pageTree({ status: 'closed' }));
    await act(() => {
      late.resolve(answer);
    });
    expect(alerts()).toEqual([announced(mine.subject, RESPONSE, message)]);
  });
});
