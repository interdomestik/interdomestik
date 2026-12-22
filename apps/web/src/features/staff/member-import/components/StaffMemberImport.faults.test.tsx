import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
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
  resume,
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
    await resume();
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
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await confirm(user);
    await screen.findByTestId('staff-import-result-recorded');
    await resume(imports({ submissions: [submission('list-1', 'rejected')] }));
    expect(within(result()!).getByText(copy.status.rejected, { exact: false })).toBeVisible();
    expect(result()).not.toHaveTextContent(copy.status.pending);
    expect(screen.getByTestId('staff-import-history-row')).toHaveTextContent(copy.status.rejected);
  });
});

describe('a correction used elsewhere', () => {
  it('H1: takes its checked preview with it', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await user.click(screen.getByTestId('staff-import-correct'));
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    await resume(imports({ submissions: [{ ...rejected, correctable: false }] }));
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
    await resume(imports());
    await waitFor(() => expect(result()).not.toBeInTheDocument());
  });

  it('asks again for a result outside the shown page, and removes it when refused', async () => {
    await record();
    mocks.outcome.mockResolvedValueOnce(failure('NOT_FOUND'));
    await resume(imports({ submissions: [submission('list-other')], hasMore: true }));
    await waitFor(() => expect(mocks.outcome).toHaveBeenCalledOnce());
    await waitFor(() => expect(result()).not.toBeInTheDocument());
  });

  it('restores a result outside the shown page only from a fresh answer', async () => {
    await record();
    const answer = deferred();
    mocks.outcome.mockReturnValueOnce(answer.promise);
    await resume(imports({ submissions: [submission('list-other')], hasMore: true }));
    await waitFor(() => expect(mocks.outcome).toHaveBeenCalledOnce());
    expect(result()).not.toBeVisible();
    await settle(answer, recorded('approved'));
    expect(result()).toBeVisible();
    expect(result()).toHaveTextContent(copy.status.approved);
  });
});

describe('late answers', () => {
  it('ignores a list answer that a newer read has replaced', async () => {
    await ready();
    const late = deferred();
    mocks.list.mockReturnValueOnce(late.promise);
    fireEvent.focus(globalThis.window);
    await resume(imports({ submissions: [submission('list-1', 'revoked')] }));
    await settle(late, imports({ submissions: [submission('list-1', 'approved')] }));
    expect(screen.getByTestId('staff-import-history-row')).toHaveTextContent(copy.status.revoked);
  });
});
