import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, useLayoutEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  check,
  confirm,
  copy,
  deferred,
  eligible,
  failure,
  fields,
  file,
  imports,
  installScreenMocks,
  lose,
  mocks,
  ready,
  recorded,
  renew,
  screenOf,
  settle,
  submission,
  type User,
} from './StaffMemberImport.test-support';

// A failed read of the route removes the whole screen. What it owed has to be there on the next one.
installScreenMocks();

const original = { entity: 'entity-1', key: 'key-1', intent: 'intent-1' };
const secret = () => file('list-of-person-1.csv');
/** The error page of the portal took the place of the screen, and its retry brought a new one. */
async function replaced() {
  cleanup();
  return ready();
}
const openCard = () => screen.findByTestId('staff-import-result-unknown');
/** Whether the browser would ask before it leaves the document. */
const asks = () => !globalThis.dispatchEvent(new Event('beforeunload', { cancelable: true }));

describe('an unconfirmed submission after the screen was lost', () => {
  it('that was recorded is found by a check, with no second submission', async () => {
    await lose(await ready());
    const user = await replaced();
    await openCard();
    expect(screen.queryByLabelText(copy.file)).not.toBeInTheDocument();
    expect(mocks.outcome).not.toHaveBeenCalled();
    mocks.outcome.mockResolvedValueOnce(recorded());
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await user.click(screen.getByTestId('staff-import-check-outcome'));
    expect(await screen.findByTestId('staff-import-result-recorded')).toBeVisible();
    const [, asked] = mocks.outcome.mock.calls[0] as [unknown, FormData];
    expect(fields(asked)).toEqual(original);
    expect(await (asked.get('file') as File).text()).toBe('a,b');
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('that was not recorded needs a check, a fresh proof and a new confirmation', async () => {
    await lose(await ready());
    const user = await replaced();
    await openCard();
    expect(screen.queryByTestId('staff-import-renew')).not.toBeInTheDocument();
    mocks.preview.mockResolvedValueOnce(eligible({ proof: 'proof-2' }));
    await renew(user);
    const card = await screen.findByTestId('staff-import-eligible');
    expect(card).toHaveTextContent(copy.reconfirm.text);
    expect(within(card).getByRole('checkbox')).not.toBeChecked();
    expect(within(card).getByTestId('staff-import-submit')).toBeDisabled();
    expect(fields(mocks.preview.mock.calls[1][1])).toEqual({ mode: 'renew', ...original });
    expect(mocks.submit).toHaveBeenCalledOnce();
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await confirm(user);
    await screen.findByTestId('staff-import-result-recorded');
    expect(mocks.submit).toHaveBeenCalledTimes(2);
    expect(fields(mocks.submit.mock.calls[1][1])).toEqual({
      ...original,
      proof: 'proof-2',
      verified: 'yes',
    });
  });

  it('loses its renewed proof and its check with the screen, also after a second loss', async () => {
    const first = await ready();
    await lose(first);
    await renew(first);
    await screen.findByTestId('staff-import-eligible');
    await replaced();
    await openCard();
    await replaced();
    await openCard();
    expect(screen.queryByTestId('staff-import-renew')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('can still be checked after the ten minutes of its proof', async () => {
    await lose(await ready());
    const now = Date.now() + 11 * 60_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const user = await replaced();
    await openCard();
    mocks.outcome.mockResolvedValueOnce(recorded());
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await user.click(screen.getByTestId('staff-import-check-outcome'));
    expect(await screen.findByTestId('staff-import-result-recorded')).toBeVisible();
    clock.mockRestore();
  });

  it('is kept while its answer is on the way, and a late answer changes no later screen', async () => {
    const answer = deferred();
    mocks.submit.mockReturnValueOnce(answer.promise);
    const first = await ready();
    await check(first);
    await confirm(first);
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
    const user = await replaced();
    await settle(answer, recorded());
    await openCard();
    mocks.outcome.mockResolvedValueOnce(recorded());
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await user.click(screen.getByTestId('staff-import-check-outcome'));
    expect(await screen.findByTestId('staff-import-result-recorded')).toBeVisible();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('is kept through failed reads of the new screen, which say that it waits', async () => {
    await lose(await ready());
    cleanup();
    mocks.list.mockResolvedValue(failure('SERVICE_UNAVAILABLE'));
    render(screenOf());
    expect(await screen.findByTestId('staff-import-error')).toHaveTextContent(
      copy.result.unknown.text
    );
    cleanup();
    mocks.list.mockResolvedValue(imports());
    await ready();
    expect(await openCard()).toBeVisible();
  });
});

describe('whose submission it is', () => {
  it('shows no fact of it before the same session is confirmed, and no file name after', async () => {
    await lose(await ready(), secret());
    cleanup();
    const answer = deferred();
    mocks.list.mockReturnValueOnce(answer.promise);
    render(screenOf());
    expect(screen.getByTestId('staff-import-loading')).toBeVisible();
    expect(screen.queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('person-1');
    await settle(answer, imports());
    await openCard();
    expect(document.body.innerHTML).not.toContain('person-1');
  });

  it('is forgotten for another session, on this screen and on every later one', async () => {
    await lose(await ready(), secret());
    mocks.list.mockResolvedValue(imports({ viewer: 'viewer-2' }));
    await replaced();
    expect(await screen.findByTestId('staff-import-note-sessionChanged')).toBeVisible();
    expect(screen.queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('person-1');
    mocks.list.mockResolvedValue(imports());
    await replaced();
    expect(await screen.findByLabelText(copy.file)).toBeInTheDocument();
    expect(screen.queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
    expect(mocks.outcome).not.toHaveBeenCalled();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('writes nothing to the storage of the browser', async () => {
    const write = vi.spyOn(Storage.prototype, 'setItem');
    await lose(await ready());
    await replaced();
    await openCard();
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
  });
});

describe('the end of the duty', () => {
  const found = async (user: User) => {
    mocks.outcome.mockResolvedValueOnce(recorded());
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await user.click(screen.getByTestId('staff-import-check-outcome'));
    await screen.findByTestId('staff-import-result-recorded');
  };
  const left = async (user: User) => {
    await user.click(screen.getByTestId('staff-import-choose-other'));
    expect(asks()).toBe(true);
    await user.click(screen.getByTestId('staff-import-leave'));
    await screen.findByLabelText(copy.file);
  };
  it.each([
    ['a receipt', found],
    ['a confirmed Leave', left],
  ])('comes with %s, and the next screen starts empty', async (_name, end) => {
    const user = await ready();
    expect(asks()).toBe(false);
    await lose(user);
    // A new document ends the memory of the tab, so the browser asks before it.
    expect(asks()).toBe(true);
    await end(user);
    expect(asks()).toBe(false);
    await replaced();
    expect(await screen.findByLabelText(copy.file)).toBeInTheDocument();
    expect(screen.queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
  });

  it('comes with a certain refusal of the first submission', async () => {
    const answer = deferred();
    mocks.submit.mockReturnValueOnce(answer.promise);
    const user = await ready();
    await check(user);
    await confirm(user);
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
    expect(asks()).toBe(true);
    await settle(answer, failure('IMPORT_CONFLICT'));
    await screen.findByTestId('staff-import-result-conflict');
    expect(asks()).toBe(false);
    await replaced();
    expect(await screen.findByLabelText(copy.file)).toBeInTheDocument();
  });
});

describe('a screen that the router hides and shows again', () => {
  type Mode = 'visible' | 'hidden';
  /** The page as the router keeps it, and beside it a later page of the same screen. */
  const kept = (first: Mode, later?: Mode, painted?: () => void) => (
    <>
      <Activity mode={first}>
        {screenOf()}
        {painted && <Painted look={painted} />}
      </Activity>
      {later && <Activity mode={later}>{screenOf()}</Activity>}
    </>
  );
  /** Looks at the document in the commit that shows the page again. */
  function Painted({ look }: Readonly<{ look: () => void }>) {
    useLayoutEffect(look, [look]);
    return null;
  }
  it('shows no earlier content, also not in the commit that shows it', async () => {
    const seen: string[] = [];
    const look = () => void seen.push(document.body.innerHTML);
    const view = render(kept('visible', undefined, look));
    await screen.findByTestId('staff-member-import');
    await lose(userEvent.setup(), secret());
    expect(document.body.innerHTML).toContain('person-1');
    view.rerender(kept('hidden', undefined, look));
    const answer = deferred();
    mocks.list.mockReturnValueOnce(answer.promise);
    seen.length = 0;
    view.rerender(kept('visible', undefined, look));
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toContain('person-1');
    expect(screen.getByTestId('staff-import-loading')).toBeVisible();
    expect(document.body.innerHTML).not.toContain('person-1');
    await settle(answer, imports());
    expect(await openCard()).toBeVisible();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('owes what a later screen of the tab sent, although it was empty itself', async () => {
    const view = render(kept('visible'));
    await screen.findByTestId('staff-member-import');
    view.rerender(kept('hidden', 'visible'));
    await screen.findByTestId('staff-member-import');
    await lose(userEvent.setup());
    view.rerender(kept('visible', 'hidden'));
    expect(await screen.findByTestId('staff-import-result-unknown')).toBeVisible();
    expect(asks()).toBe(true);
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('does not bring back a duty that a later screen ended', async () => {
    const view = render(kept('visible'));
    await screen.findByTestId('staff-member-import');
    const user = userEvent.setup();
    await lose(user);
    view.rerender(kept('hidden', 'visible'));
    await screen.findByTestId('staff-import-result-unknown');
    await user.click(screen.getByTestId('staff-import-choose-other'));
    await user.click(screen.getByTestId('staff-import-leave'));
    await waitFor(() => expect(asks()).toBe(false));
    view.rerender(kept('visible', 'hidden'));
    await screen.findByTestId('staff-import-choose');
    expect(screen.queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
    expect(asks()).toBe(false);
  });

  it('finds by a check what was recorded while it was hidden', async () => {
    const answer = deferred();
    mocks.submit.mockReturnValueOnce(answer.promise);
    const view = render(kept('visible'));
    await screen.findByTestId('staff-member-import');
    const user = userEvent.setup();
    await check(user);
    await confirm(user);
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
    view.rerender(kept('hidden'));
    await settle(answer, recorded());
    view.rerender(kept('visible'));
    await openCard();
    mocks.outcome.mockResolvedValueOnce(recorded());
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await user.click(screen.getByTestId('staff-import-check-outcome'));
    expect(await screen.findByTestId('staff-import-result-recorded')).toBeVisible();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });
});
