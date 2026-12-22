import type english from '@/messages/en/sponsors.json';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { StaffMemberImport } from './StaffMemberImport';
import {
  arrive,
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
  resume,
  settle,
  submission,
  unknown,
} from './StaffMemberImport.test-support';

// The neighbouring orders of B2 and B4 that R-02 found on 1cb07e5a8 and on 416cf1c39, through the
// real screen. Each was red on the head it was found on.
installScreenMocks();

const two = [
  { id: 'entity-1', name: 'Entity A' },
  { id: 'entity-2', name: 'Entity B' },
];
async function catalogue(locale: string) {
  const messages = (await import(`@/messages/${locale}/sponsors.json`)).default as typeof english;
  return { messages, staff: messages.sponsors.memberImportStaff };
}

describe('R-02 rounds 5 and 6 on the staff screen', () => {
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
    arrive(field, file('again.csv'));
    expect(note).toBeVisible();
    // The field that survived shows no file that the form does not hold.
    expect(field.value).toBe('');
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('staff-import-check'));
    expect(screen.getByTestId('staff-import-no-file')).toBeVisible();
    expect(mocks.preview).toHaveBeenCalledOnce();
  });

  it('B4: takes no file of an entity that the fresh history no longer lists', async () => {
    mocks.list.mockResolvedValue(imports({ entities: two }));
    const user = await ready();
    await user.selectOptions(screen.getByLabelText(copy.entity), 'entity-1');
    const field = screen.getByLabelText<HTMLInputElement>(copy.file);
    fireEvent.click(field);
    await resume(imports({ entities: [two[1]] }));
    const note = screen.getByTestId('staff-import-note-entityGone');
    arrive(field, file('for-a.csv'));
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
    arrive(field, file('for-a.csv'));
    expect(field.value).toBe('');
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

  // Round 6, the two orders that R-02 found on 416cf1c39, and the native field.
  it('B4: offers no file field before an entity is set, and sets the only assignment itself', async () => {
    mocks.list.mockResolvedValue(imports({ entities: two }));
    const user = await ready();
    const field = screen.getByLabelText<HTMLInputElement>(copy.file);
    expect(field).toBeDisabled();
    expect(screen.getByTestId('staff-import-check')).toBeDisabled();
    // A file that arrives all the same, and the history then leaves only entity A.
    fireEvent.click(field);
    arrive(field, file('for-none.csv'));
    expect(screen.getByTestId('staff-import-note-fileNotTaken')).toBeVisible();
    expect(field.value).toBe('');
    await resume(imports({ entities: [two[0]] }));
    expect(screen.getByTestId('staff-import-choose')).toHaveTextContent('Entity A');
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    expect(screen.getByLabelText(copy.file)).toBeEnabled();
    await user.click(screen.getByTestId('staff-import-check'));
    expect(screen.getByTestId('staff-import-no-file')).toBeVisible();
    // Entity A goes during the next return: nothing of it is checked under entity B.
    await resume(imports({ entities: [two[1]] }));
    await user.click(screen.getByTestId('staff-import-check'));
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('B4: ends the file and empties its field when the person chooses another entity', async () => {
    mocks.list.mockResolvedValue(imports({ entities: two }));
    const user = await ready();
    await user.selectOptions(screen.getByLabelText(copy.entity), 'entity-1');
    const field = screen.getByLabelText<HTMLInputElement>(copy.file);
    await user.upload(field, file('for-a.csv'));
    expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('for-a.csv');
    expect(field.files).toHaveLength(1);
    await user.selectOptions(screen.getByLabelText(copy.entity), 'entity-2');
    expect(screen.getByTestId('staff-import-note-fileNotTaken')).toHaveTextContent(
      copy.note.fileNotTaken
    );
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    expect(field.value).toBe('');
    expect(field.files).toHaveLength(0);
    await user.click(screen.getByTestId('staff-import-check'));
    expect(screen.getByTestId('staff-import-no-file')).toBeVisible();
    expect(mocks.preview).not.toHaveBeenCalled();
    // A file chosen now is one for entity B, and is checked under it.
    await user.upload(field, file('for-b.csv'));
    await user.click(screen.getByTestId('staff-import-check'));
    await screen.findByTestId('staff-import-eligible');
    const [, form] = mocks.preview.mock.calls[0] as [unknown, FormData];
    expect(form.get('entity')).toBe('entity-2');
    expect((form.get('file') as File).name).toBe('for-b.csv');
  });

  // R-02 on c1bebbcd2, point 5.
  it('keeps the entity and the file field when the refresh after an open submission fails', async () => {
    const user = await ready();
    await lose(user);
    mocks.list.mockResolvedValue(failure('SERVICE_UNAVAILABLE'));
    await user.click(screen.getByTestId('staff-import-choose-other'));
    await user.click(screen.getByTestId('staff-import-leave'));
    await screen.findByTestId('staff-import-uncertain');
    const card = screen.getByTestId('staff-import-choose');
    expect(within(card).getByText(copy.entity).nextElementSibling).toHaveTextContent(/^Entity$/);
    expect(screen.getByLabelText(copy.file)).toBeEnabled();
    expect(screen.getByTestId('staff-import-check')).toBeDisabled();
  });
});

describe('the order of entity and file', () => {
  it.each(['en', 'sq', 'mk', 'sr', 'de'] as const)(
    'is said in %s with two entities',
    async locale => {
      mocks.list.mockResolvedValue(imports({ entities: two }));
      const { messages, staff } = await catalogue(locale);
      render(
        <NextIntlClientProvider locale={locale} timeZone="Europe/Skopje" messages={messages}>
          <StaffMemberImport />
        </NextIntlClientProvider>
      );
      const field = await screen.findByLabelText(staff.file);
      expect(staff.entityFirst).toMatch(/^[^.]+\.$/);
      // Said where the choice is made, and with the field that waits for it.
      expect(screen.getByText(staff.entityFirst)).toBeVisible();
      expect(screen.getByLabelText(staff.entity)).toHaveAccessibleDescription(staff.entityFirst);
      expect(field).toBeDisabled();
      expect(field).toHaveAccessibleDescription(`${staff.entityFirst} ${staff.fileHelp}`);
    }
  );

  it('is not said when there is nothing to choose', async () => {
    await ready();
    expect(screen.getByLabelText(copy.file)).toHaveAccessibleDescription(copy.fileHelp);
  });
});
