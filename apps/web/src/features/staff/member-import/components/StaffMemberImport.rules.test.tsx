import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  check,
  confirm,
  copy,
  deferred,
  eligible,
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
  resume,
  settle,
  submission,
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
    fireEvent.focus(globalThis.window);
    await screen.findByTestId('staff-import-loading');
    expect(shown).toEqual([]);
    await settle(read, imports());
    const card = screen.getByTestId('staff-import-choose');
    expect(card).toHaveTextContent(copy.note.checkCleared);
    await waitFor(() => expect(within(card).getByRole('heading')).toHaveFocus());
    expect(shown).toEqual(['staff-import-choose']);
    expect(within(card).getByTestId('staff-import-check')).toBeEnabled();
  });

  it('moves nothing at a return that cleared nothing', async () => {
    await ready();
    const shown = scrolls();
    await resume();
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
    await resume();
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
    await resume(imports({ entities: [] }));
    expect(screen.getByTestId('staff-import-result-unknown')).toHaveTextContent(
      copy.note.openDropped
    );
    await resume(imports());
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
    await resume(failure('FORBIDDEN'));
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
    await user.click(screen.getByTestId('staff-import-correct'));
    const field = screen.getByLabelText<HTMLInputElement>(copy.file);
    // The file dialog is open. Its closing is a return, and the history now shows the list replaced.
    fireEvent.click(field);
    await resume(imports({ submissions: [{ ...rejected, correctable: false }] }));
    const note = screen.getByTestId('staff-import-note-correctionUsed');
    fireEvent.change(field, { target: { files: [file('corrected.csv')] } });
    expect(note).toBeVisible();
    expect(screen.getByTestId('staff-import-note-correctionUsed')).toBe(note);
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('staff-import-check'));
    expect(screen.getByTestId('staff-import-no-file')).toBeVisible();
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('B4: keeps a file with its correction only while the history shows it as correctable', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await user.click(screen.getByTestId('staff-import-correct'));
    await user.upload(screen.getByLabelText(copy.file), file('corrected.csv'));
    await resume(imports({ submissions: [rejected] }));
    expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('corrected.csv');
    await resume(imports({ submissions: [{ ...rejected, correctable: false }] }));
    expect(screen.getByTestId('staff-import-note-correctionUsed')).toBeVisible();
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
  });

  // Round 5, the neighbours of B2 and B4 that R-02 found on 1cb07e5a8.
  it('B2: takes no renewal that answers after a newer history', async () => {
    const user = await ready();
    const first = deferred();
    const renewal = deferred();
    mocks.submit.mockReturnValueOnce(first.promise);
    mocks.outcome.mockResolvedValue(unknown);
    await check(user);
    await confirm(user);
    await resume();
    await user.click(await screen.findByTestId('staff-import-check-outcome'));
    await screen.findByTestId('staff-import-result-stillUnknown');
    mocks.preview.mockReturnValueOnce(renewal.promise);
    await user.click(screen.getByTestId('staff-import-renew'));
    // The first submission answers late, and the history it starts shows no assignment at all.
    mocks.list.mockResolvedValue(imports({ entities: [] }));
    await settle(first, recorded());
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(3));
    await settle(renewal, eligible({ proof: 'proof-2' }));
    const card = await screen.findByTestId('staff-import-result-stillUnknown');
    expect(card).toHaveTextContent(copy.note.renewalEnded);
    expect(card).not.toHaveTextContent('list.csv');
    expect(screen.queryByTestId('staff-import-eligible')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('B4: takes no file for a correction that ended while the same field stayed', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await user.click(screen.getByTestId('staff-import-correct'));
    await check(user, file('corrected.csv'));
    // The history that follows the submission answers late.
    const read = deferred();
    mocks.list.mockReturnValueOnce(read.promise);
    await confirm(user);
    await screen.findByTestId('staff-import-result-recorded');
    // Meanwhile the old history still offers the correction, and its file dialog is opened.
    await user.click(screen.getByTestId('staff-import-correct'));
    const field = screen.getByLabelText<HTMLInputElement>(copy.file);
    fireEvent.click(field);
    const replaced = [submission('list-1'), { ...rejected, correctable: false }];
    await settle(read, imports({ submissions: replaced }));
    expect(screen.getByLabelText(copy.file)).toBe(field);
    const note = screen.getByTestId('staff-import-note-correctionUsed');
    fireEvent.change(field, { target: { files: [file('again.csv')] } });
    expect(note).toBeVisible();
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('staff-import-check'));
    expect(screen.getByTestId('staff-import-no-file')).toBeVisible();
    expect(mocks.preview).toHaveBeenCalledOnce();
  });

  const two = [
    { id: 'entity-1', name: 'Entity A' },
    { id: 'entity-2', name: 'Entity B' },
  ];

  it('B4: takes no file of an entity that the fresh history no longer lists', async () => {
    mocks.list.mockResolvedValue(imports({ entities: two }));
    const user = await ready();
    await user.selectOptions(screen.getByLabelText(copy.entity), 'entity-1');
    const field = screen.getByLabelText<HTMLInputElement>(copy.file);
    fireEvent.click(field);
    await resume(imports({ entities: [two[1]] }));
    const note = screen.getByTestId('staff-import-note-entityGone');
    fireEvent.change(field, { target: { files: [file('for-a.csv')] } });
    // The file was chosen for entity A. It is not checked under entity B, and the notice stays.
    expect(note).toBeVisible();
    expect(screen.getByTestId('staff-import-note-entityGone')).toBe(note);
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('staff-import-check'));
    expect(screen.getByTestId('staff-import-no-file')).toBeVisible();
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('B4: takes no file when the person chose another entity while the dialog was open', async () => {
    mocks.list.mockResolvedValue(imports({ entities: two }));
    const user = userEvent.setup();
    await ready();
    await user.selectOptions(screen.getByLabelText(copy.entity), 'entity-1');
    const field = screen.getByLabelText<HTMLInputElement>(copy.file);
    fireEvent.click(field);
    await user.selectOptions(screen.getByLabelText(copy.entity), 'entity-2');
    fireEvent.change(field, { target: { files: [file('for-a.csv')] } });
    expect(screen.getByTestId('staff-import-note-fileNotTaken')).toHaveTextContent(
      copy.note.fileNotTaken
    );
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    // The next dialog is opened for entity B, and its file is taken.
    fireEvent.click(field);
    fireEvent.change(field, { target: { files: [file('for-b.csv')] } });
    expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('for-b.csv');
    expect(screen.queryByTestId('staff-import-note-fileNotTaken')).not.toBeInTheDocument();
  });
});
