import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  clickStaffControl,
  arrive,
  check,
  confirm,
  copy,
  deferred,
  failure,
  file,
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
  unknown,
} from './StaffMemberImport.test-support';

// The four blockers of R-02 on f6fbebe22, through the real screen. Each was red there.
// (a) What stays after a fresh history is what that history allows again.
// (b) A submission without a known outcome is owed a check until an outcome, a Leave or another
//     session.
installScreenMocks();

// F14 section 3: at 390 x 844 the note pushed the check button below the screen (f14/after.txt).
describe('a return that clears a check', () => {
  /** Every element that was scrolled to the start of the view, by the test id of its card. */
  function scrolls() {
    const shown: string[] = [];
    Element.prototype.scrollIntoView = function start(this: Element, options) {
      expect(options).toEqual({ block: 'start' });
      shown.push(this.closest('[data-testid^="staff-import-"]')?.getAttribute('data-testid') ?? '');
    };
    return shown;
  }

  it('shows the form from its start when it is back, not the loading card before it', async () => {
    const user = await ready();
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    const shown = scrolls();
    // The history answers late: until then only the loading card exists.
    const read = deferred();
    mocks.list.mockReturnValueOnce(read.promise);
    const page = turnPage();
    await screen.findByTestId('staff-import-loading');
    expect(shown).toEqual([]);
    await settle(read, imports());
    await page;
    const card = screen.getByTestId('staff-import-choose');
    expect(card).toHaveTextContent(copy.note.checkCleared);
    await waitFor(() => expect(within(card).getByRole('heading')).toHaveFocus());
    expect(shown).toEqual(['staff-import-choose']);
    expect(within(card).getByTestId('staff-import-check')).toBeEnabled();
  });

  it('moves nothing at a return that cleared nothing', async () => {
    await ready();
    const shown = scrolls();
    await turnPage();
    expect(shown).toEqual([]);
    expect(screen.getByTestId('staff-import-choose')).not.toHaveTextContent(copy.note.checkCleared);
  });
});

describe('R-02 round 4 on the staff screen', () => {
  it('B1: shows no result that the fresh history does not show', async () => {
    const user = await ready();
    await check(user);
    // The assignment of that entity ended; the one that is left has no submissions.
    mocks.list.mockResolvedValue(imports({ entities: [{ id: 'entity-2', name: 'Other' }] }));
    await confirm(user);
    const note = await screen.findByTestId('staff-import-note-resultCleared');
    expect(note).toHaveTextContent(copy.note.resultCleared);
    expect(screen.queryByTestId('staff-import-result-recorded')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-import-choose')).not.toHaveTextContent(copy.status.pending);
  });

  it('B2: ends a renewed request when the first submission answers late', async () => {
    const user = await ready();
    const first = deferred();
    mocks.submit.mockReturnValueOnce(first.promise);
    mocks.outcome.mockResolvedValue(unknown);
    await check(user);
    await confirm(user);
    await turnPage();
    await screen.findByTestId('staff-import-result-unknown');
    await renew(user);
    expect(await screen.findByTestId('staff-import-eligible')).toHaveTextContent('list.csv');
    // The returned list of a correction would be replaced by now; no history allows the renewal.
    await settle(first, recorded());
    const card = await screen.findByTestId('staff-import-result-stillUnknown');
    await waitFor(() => expect(card).toHaveTextContent(copy.note.renewalEnded));
    expect(card).not.toHaveTextContent('list.csv');
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('B3: keeps the duty to check while the assignment is gone, and after it is back', async () => {
    const user = await ready();
    await lose(user);
    await turnPage(imports({ entities: [] }));
    expect(screen.getByTestId('staff-import-result-unknown')).toHaveTextContent(
      copy.note.openDropped
    );
    await turnPage(imports());
    // The same person, with access again: still the same submission, and no form for another one.
    const card = screen.getByTestId('staff-import-result-unknown');
    expect(card).not.toHaveTextContent(copy.note.openDropped);
    expect(screen.queryByLabelText(copy.file)).not.toBeInTheDocument();
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.preview).toHaveBeenCalledOnce();
    await user.click(within(card).getByTestId('staff-import-check-outcome'));
    await screen.findByTestId('staff-import-result-stillUnknown');
    expect(mocks.outcome).toHaveBeenCalledOnce();
  });

  it('B3: says that the submission still waits while the history is refused, and offers a retry', async () => {
    const user = await ready();
    await lose(user);
    await turnPage(failure('FORBIDDEN'));
    const refused = screen.getByTestId('staff-import-refused');
    expect(refused).toHaveTextContent(copy.result.unknown.text);
    expect(screen.queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
    mocks.list.mockResolvedValue(imports());
    await user.click(within(refused).getByRole('button', { name: copy.retry }));
    expect(await screen.findByTestId('staff-import-result-unknown')).toBeVisible();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('B4: takes no file from the field of a correction that was replaced meanwhile', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await clickStaffControl(user, 'staff-import-correct');
    const field = screen.getByLabelText<HTMLInputElement>(copy.file);
    // The file dialog is open. Its closing is a return, and the history now shows the list replaced.
    fireEvent.click(field);
    await turnPage(imports({ submissions: [{ ...rejected, correctable: false }] }));
    const note = screen.getByTestId('staff-import-note-correctionUsed');
    arrive(field, file('corrected.csv'));
    expect(note).toBeVisible();
    expect(screen.getByTestId('staff-import-note-correctionUsed')).toBe(note);
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    await clickStaffControl(user, 'staff-import-check');
    expect(screen.getByTestId('staff-import-no-file')).toBeVisible();
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('B4: keeps a file with its correction only while the history shows it as correctable', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await clickStaffControl(user, 'staff-import-correct');
    await user.upload(screen.getByLabelText(copy.file), file('corrected.csv'));
    await turnPage(imports({ submissions: [rejected] }));
    expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('corrected.csv');
    await turnPage(imports({ submissions: [{ ...rejected, correctable: false }] }));
    expect(screen.getByTestId('staff-import-note-correctionUsed')).toBeVisible();
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
  });
});
