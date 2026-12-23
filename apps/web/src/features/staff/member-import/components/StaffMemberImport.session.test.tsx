import { MemberImportSession } from '@/components/membership/member-import-session';
import messages from '@/messages/en/sponsors.json';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useEffect, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { StaffMemberImport } from './StaffMemberImport';
import {
  check,
  copy,
  file,
  imports,
  installScreenMocks,
  mocks,
  resume,
  submission,
} from './StaffMemberImport.test-support';

// The page keys the screen by the signed-in person, and its refresh gives another person a new
// screen. Here the refresh does the same, so what a remount loses is lost here too.
installScreenMocks();

function Page({ first, next }: Readonly<{ first: string; next: string }>) {
  const [person, setPerson] = useState(first);
  useEffect(() => {
    mocks.refreshShell.mockImplementation(() => setPerson(next));
  }, [next]);
  return (
    <NextIntlClientProvider locale="en" timeZone="Europe/Skopje" messages={messages}>
      <MemberImportSession>
        <StaffMemberImport key={person} />
      </MemberImportSession>
    </NextIntlClientProvider>
  );
}
/** The page as `first` opened it; its refresh finds `next` signed in. */
async function open(first: string, next: string) {
  const user = userEvent.setup();
  render(<Page first={first} next={next} />);
  await screen.findByTestId('staff-member-import');
  return user;
}
const picker = () => screen.getByLabelText<HTMLInputElement>(copy.file);
const second = (patch = {}) => imports({ viewer: 'viewer-2', ...patch });

describe('another person under the open screen', () => {
  it('is told that the session changed, on a new screen and with the focus there', async () => {
    const user = await open('person-1', 'person-2');
    await user.upload(picker(), file('list-of-person-1.csv'));
    const before = picker();
    mocks.list.mockResolvedValue(second());
    await resume();
    expect(await screen.findByTestId('staff-import-note-sessionChanged')).toBeVisible();
    await waitFor(() => expect(before).not.toBeInTheDocument());
    expect(mocks.refreshShell).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { name: copy.choose.title })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(copy.note.sessionChanged);
  });

  it('gets no name, file, check or history of the first person with that note', async () => {
    mocks.list.mockResolvedValueOnce(imports({ submissions: [submission('list-of-person-1')] }));
    const user = await open('person-1', 'person-2');
    expect(screen.getAllByTestId('staff-import-history-row')).toHaveLength(1);
    await check(user, file('list-of-person-1.csv'));
    await screen.findByTestId('staff-import-eligible');
    mocks.list.mockResolvedValue(second());
    await resume();
    const note = await screen.findByTestId('staff-import-note-sessionChanged');
    expect(note).not.toHaveTextContent('person-1');
    expect(document.body.innerHTML).not.toContain('person-1');
    expect(screen.queryByTestId('staff-import-history-row')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-import-eligible')).not.toBeInTheDocument();
    expect(picker().files).toHaveLength(0);
  });

  it('starts without a note when the page opens', async () => {
    await open('person-1', 'person-1');
    expect(screen.queryByTestId('staff-import-note-sessionChanged')).not.toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });
});

describe('the native file field', () => {
  it('is emptied by the changed session itself, without a new screen', async () => {
    const user = await open('person-1', 'person-1');
    await user.upload(picker(), file());
    expect(picker().files).toHaveLength(1);
    mocks.list.mockResolvedValue(second());
    await resume();
    await screen.findByTestId('staff-import-choose');
    expect(picker().files).toHaveLength(0);
    expect(picker().value).toBe('');
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
  });
});
