import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, useLayoutEffect } from 'react';
import { describe, expect, it } from 'vitest';
import {
  check,
  confirm,
  deferred,
  file,
  imports,
  installScreenMocks,
  lose,
  mocks,
  recorded,
  screenOf,
  settle,
  submission,
} from './StaffMemberImport.test-support';

// The router keeps a hidden copy of a page that was left, and can show it again.
installScreenMocks();

const secret = () => file('list-of-person-1.csv');
const openCard = () => screen.findByTestId('staff-import-result-unknown');
/** Whether the browser would ask before it leaves the document. */
const asks = () => !globalThis.dispatchEvent(new Event('beforeunload', { cancelable: true }));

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
