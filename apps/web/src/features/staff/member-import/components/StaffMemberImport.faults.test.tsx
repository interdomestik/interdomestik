import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  clickStaffControl,
  check,
  confirm,
  copy,
  deferred,
  eligible,
  failure,
  fields,
  formatErrors,
  imports,
  installScreenMocks,
  lose,
  mocks,
  ready,
  recorded,
  rejected,
  renew,
  turnPage,
  settle,
  submission,
} from './StaffMemberImport.test-support';

// The faults R-02 and the joint design found in the first version of this screen. Every case was
// red against its two hooks before the reducer replaced them.
installScreenMocks();

const result = () => screen.queryByTestId('staff-import-result-recorded');

describe('a changed session', () => {
  it('B2: drops the earlier attempt and its late answer without a remount', async () => {
    const user = await ready();
    await check(user);
    const late = deferred();
    mocks.submit.mockReturnValueOnce(late.promise);
    await confirm(user);
    mocks.list.mockResolvedValue(imports({ viewer: 'viewer-2' }));
    await turnPage();
    await settle(late, recorded());
    expect(result()).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-import-history-empty')).toBeInTheDocument();
    expect(screen.getByLabelText(copy.file)).toBeInTheDocument();
  });
});

describe('an unconfirmed submission', () => {
  it('B3: is not called "nothing submitted" while its renewed check waits', async () => {
    const user = await ready();
    await lose(user);
    await renew(user);
    const panel = await screen.findByTestId('staff-import-eligible');
    expect(panel).not.toHaveTextContent('Nothing has been submitted yet');
  });

  it('is not beside an empty history, which would say that nothing was submitted', async () => {
    const user = await ready();
    expect(screen.getByTestId('staff-import-history-empty')).toBeVisible();
    await lose(user);
    await screen.findByTestId('staff-import-check-outcome');
    expect(screen.queryByTestId('staff-import-history-empty')).not.toBeInTheDocument();
  });

  it('B3: keeps its outcome check when the renewal finds format errors', async () => {
    const user = await ready();
    await lose(user);
    mocks.preview.mockResolvedValueOnce(formatErrors([{ line: 2, issues: [{ code: 'expired' }] }]));
    await renew(user);
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId('staff-import-check-outcome')).toBeEnabled();
    expect(screen.queryByTestId('staff-import-check')).not.toBeInTheDocument();
  });

  it('has no file input beside it, so another file cannot replace it silently', async () => {
    const user = await ready();
    await lose(user);
    expect(screen.queryByLabelText(copy.file)).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-import-check-outcome')).toBeEnabled();
  });

  it.each(['IMPORT_CONFLICT', 'VALIDATION_ERROR', 'NOT_FOUND'])(
    'stays open when its repeated submission answers %s',
    async code => {
      const user = await ready();
      await lose(user);
      await renew(user);
      mocks.submit.mockResolvedValueOnce(failure(code));
      await confirm(user);
      expect(await screen.findByTestId('staff-import-check-outcome')).toBeEnabled();
      expect(screen.queryByTestId('staff-import-check')).not.toBeInTheDocument();
    }
  );
});

describe('content recorded without a visible receipt', () => {
  it('stays unknown on every retry, and is left without a second submission', async () => {
    const user = await ready();
    await lose(user);
    mocks.preview.mockResolvedValue(failure('IMPORT_OUTCOME_UNKNOWN'));
    await renew(user);
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(2));
    await user.click(await screen.findByTestId('staff-import-renew'));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(3));
    // The first step only explains; the attempt is still there.
    await user.click(await screen.findByTestId('staff-import-choose-other'));
    expect(screen.getByText(copy.abandon.text)).toBeVisible();
    expect(screen.queryByLabelText(copy.file)).not.toBeInTheDocument();
    await user.click(screen.getByTestId('staff-import-leave'));
    await screen.findByLabelText(copy.file);
    await waitFor(() => expect(screen.getByTestId('staff-import-check')).toBeEnabled());
    mocks.preview.mockResolvedValue(eligible({ key: 'key-2' }));
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    // A new request: neither the key nor the intent of the one that was left.
    expect(fields(mocks.preview.mock.calls.at(-1)![1])).toEqual({
      mode: 'new',
      entity: 'entity-1',
    });
    expect(mocks.submit).toHaveBeenCalledOnce();
  });
});

describe('one current status', () => {
  it('B4: shows a newer decision in the result and in the history alike', async () => {
    const user = await ready();
    await check(user);
    const history = deferred();
    mocks.list.mockReturnValueOnce(history.promise);
    await confirm(user);
    await screen.findByTestId('staff-import-result-recorded');
    expect(result()).toHaveTextContent(copy.status.pending);
    await settle(history, imports({ submissions: [submission('list-1', 'rejected')] }));
    expect(within(result()!).getByText(copy.status.rejected, { exact: false })).toBeVisible();
    expect(result()).not.toHaveTextContent(copy.status.pending);
    expect(screen.getByTestId('staff-import-history-row')).toHaveTextContent(copy.status.rejected);
  });
});

describe('a correction used elsewhere', () => {
  it('H1: takes its checked preview with it', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await clickStaffControl(user, 'staff-import-correct');
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    await turnPage(imports({ submissions: [{ ...rejected, correctable: false }] }));
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});

describe('a replaced assignment under the same viewer tag', () => {
  async function record() {
    const user = await ready();
    await check(user);
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await confirm(user);
    await screen.findByTestId('staff-import-result-recorded');
  }

  it('removes a result that the complete history no longer holds', async () => {
    await record();
    await turnPage(imports());
    await waitFor(() => expect(result()).not.toBeInTheDocument());
  });

  it('clears a result outside the shown page, and uploads nothing by itself', async () => {
    await record();
    await turnPage(imports({ submissions: [submission('list-other')], hasMore: true }));
    expect(result()).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-import-choose')).toBeVisible();
    expect(mocks.outcome).not.toHaveBeenCalled();
    expect(mocks.preview).toHaveBeenCalledOnce();
  });
});

describe('late answers', () => {
  it('ignores a list answer that a newer read has replaced', async () => {
    await ready();
    const late = deferred();
    mocks.list.mockReturnValueOnce(late.promise);
    const page = turnPage();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    await turnPage(imports({ submissions: [submission('list-1', 'revoked')] }));
    await settle(late, imports({ submissions: [submission('list-1', 'approved')] }));
    await page;
    expect(screen.getByTestId('staff-import-history-row')).toHaveTextContent(copy.status.revoked);
  });
});

describe('an empty history after a recorded submission', () => {
  const history = () => screen.getByRole('region', { name: copy.history.title });
  const listed = imports({ submissions: [submission()] });

  it('is pending until the submission is listed', async () => {
    const user = await ready();
    await check(user);
    const answer = deferred();
    mocks.list.mockReturnValueOnce(answer.promise);
    await confirm(user);
    expect(await screen.findByTestId('staff-import-result-recorded')).toBeVisible();
    expect(history()).toHaveAttribute('aria-busy', 'true');
    expect(within(history()).queryByText(copy.history.empty)).not.toBeInTheDocument();
    expect(within(history()).getByText(copy.refreshing)).toBeVisible();
    await settle(answer, listed);
    expect(within(history()).queryByText(copy.refreshing)).not.toBeInTheDocument();
    expect(within(history()).getByTestId('staff-import-history-row')).toHaveTextContent(
      copy.status.pending
    );
  });

  it('is not called empty when it could not be read', async () => {
    const user = await ready();
    await check(user);
    mocks.list.mockRejectedValueOnce(new Error('connection lost'));
    await confirm(user);
    const retry = await screen.findByTestId('staff-import-uncertain');
    expect(result()).toBeVisible();
    expect(within(history()).queryByText(copy.history.empty)).not.toBeInTheDocument();
    expect(within(history()).queryByText(copy.refreshing)).not.toBeInTheDocument();
    mocks.list.mockResolvedValueOnce(listed);
    await user.click(within(retry).getByRole('button'));
    expect(await within(history()).findByTestId('staff-import-history-row')).toHaveTextContent(
      copy.status.pending
    );
  });
});
