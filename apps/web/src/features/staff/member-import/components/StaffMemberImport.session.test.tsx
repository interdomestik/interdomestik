import {
  announceMarker,
  guardedScreen,
  holdResponse,
  htmlResponse,
  marker,
  response,
  staff,
} from '@/components/shell/account-tab-guard.test-support';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  check,
  confirm,
  copy,
  deferred,
  file,
  imports,
  installScreenMocks,
  mocks,
  Personal,
  recorded,
  resume,
  screenOf,
  settle,
  submission,
} from './StaffMemberImport.test-support';

// The refresh really replaces the screen here, so what a remount loses is lost here too.
vi.mock('next-intl', importActual => importActual());
installScreenMocks();

/** The page as `first` opened it; its refresh finds `next` signed in. */
async function open(first: string, next: string) {
  const user = userEvent.setup();
  render(<Personal first={first} next={next} />);
  await screen.findByTestId('staff-member-import');
  return user;
}
const picker = () => screen.getByLabelText<HTMLInputElement>(copy.file);
const second = (patch = {}) => imports({ viewer: 'viewer-2', ...patch });

it.each(['button', 'online'] as const)(
  'forces an account recheck after a 503 through %s and keeps the chosen file',
  async recovery => {
    marker(staff);
    render(guardedScreen(staff, screenOf()));
    const user = userEvent.setup();
    await screen.findByTestId('staff-member-import');
    const sheet = file();
    await user.upload(picker(), sheet);

    const failCheck = holdResponse();
    await announceMarker();
    await failCheck(htmlResponse('', 503));
    const retry = await screen.findByRole('button', { name: copy.retry });
    expect(picker()).toBeVisible();
    expect(picker().files?.[0]).toBe(sheet);
    expect(mocks.list).toHaveBeenCalledOnce();

    const finishCheck = holdResponse();
    if (recovery === 'button') await user.click(retry);
    else fireEvent(window, new Event('online'));
    expect(retry).not.toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledOnce();
    await finishCheck(response(staff));
    expect(picker().files?.[0]).toBe(sheet);
    await check(user, sheet);
    await screen.findByTestId('staff-import-eligible');
  }
);

it('keeps a sent submission answer until the guard confirms the same account', async () => {
  marker(staff);
  const submitted = deferred();
  mocks.submit.mockReturnValueOnce(submitted.promise);
  render(guardedScreen(staff, screenOf()));
  const user = userEvent.setup();
  await screen.findByTestId('staff-member-import');
  await check(user);
  await confirm(user);
  expect(mocks.submit).toHaveBeenCalledOnce();

  const finishCheck = holdResponse();
  await announceMarker();
  await settle(submitted, recorded());
  expect(screen.queryByTestId('staff-import-result-recorded')).not.toBeInTheDocument();
  expect(mocks.list).toHaveBeenCalledOnce();

  mocks.list.mockResolvedValueOnce(imports({ submissions: [submission('list-1')] }));
  await finishCheck(response(staff));
  expect(await screen.findByTestId('staff-import-result-recorded')).toBeVisible();
  expect(mocks.submit).toHaveBeenCalledOnce();
});

describe('another person under the open screen', () => {
  it.each(['marker', 'remount', 'assignment'] as const)(
    'drops a pending file read after a change of %s',
    async change => {
      if (change === 'marker') {
        marker(staff);
        render(guardedScreen(staff, screenOf()));
      } else if (change === 'remount') {
        await open('person-1', 'person-2');
      } else {
        render(
          <StrictMode>
            <Personal first="person-1" next="person-1" />
          </StrictMode>
        );
      }
      const sheet = file('previous.csv');
      const bytes = deferred();
      const read = vi.fn(() => bytes.promise);
      Object.defineProperty(sheet, 'arrayBuffer', { value: read });
      await screen.findByTestId('staff-member-import');
      expect(mocks.list).toHaveBeenCalledOnce();
      await check(userEvent.setup(), sheet);
      expect(read).toHaveBeenCalledOnce();

      if (change === 'marker') marker({ ...staff, id: 'staff-peer' });
      else if (change === 'remount') {
        mocks.list.mockResolvedValue(second());
        await resume();
        await screen.findByTestId('staff-import-note-sessionChanged');
        expect(mocks.refreshShell).toHaveBeenCalledOnce();
      } else {
        await resume(imports({ entities: [{ id: 'entity-2', name: 'Other entity' }] }));
        await screen.findByTestId('staff-member-import');
      }

      await settle(bytes, new ArrayBuffer(3));
      expect(mocks.preview).not.toHaveBeenCalled();
      expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
      expect(screen.queryByTestId('staff-import-eligible')).not.toBeInTheDocument();
    }
  );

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
