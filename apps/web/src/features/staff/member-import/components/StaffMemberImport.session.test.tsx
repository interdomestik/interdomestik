import { guardedScreen } from '@/components/membership/member-import-screen.test-support';
import {
  announceMarker,
  fetchViewer,
  holdResponse,
  htmlResponse,
  marker,
  response,
  staff,
} from '@/components/shell/account-tab-guard.test-support';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  turnPage,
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

it('retries the check after a 503 with the same control and keeps the chosen file', async () => {
  marker(staff);
  render(guardedScreen(staff, screenOf()));
  const user = userEvent.setup();
  await screen.findByTestId('staff-member-import');
  const sheet = file();
  await user.upload(picker(), sheet);
  const checkButton = screen.getByTestId('staff-import-check');
  fetchViewer.mockResolvedValueOnce(htmlResponse('', 503));
  await user.click(checkButton);
  expect(await screen.findByTestId('staff-import-account-notice')).toBeVisible();
  expect(picker()).toBeVisible();
  expect(picker().files?.[0]).toBe(sheet);
  expect(mocks.list).toHaveBeenCalledOnce();
  expect(mocks.preview).not.toHaveBeenCalled();
  await act(() => {
    fireEvent(window, new Event('online'));
    return Promise.resolve();
  });
  expect(mocks.preview).not.toHaveBeenCalled();
  await user.click(checkButton);
  await screen.findByTestId('staff-import-eligible');
  expect(mocks.preview).toHaveBeenCalledOnce();
});

it('delivers a sent submission answer while main checks the account', async () => {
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
  mocks.list.mockResolvedValueOnce(imports({ submissions: [submission('list-1')] }));
  await settle(submitted, recorded());
  expect(await screen.findByTestId('staff-import-result-recorded')).toBeVisible();
  await finishCheck(response(staff));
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
        mocks.list.mockResolvedValue(
          imports({
            entities: [
              { id: 'entity-1', name: 'Entity' },
              { id: 'entity-2', name: 'Other entity' },
            ],
          })
        );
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
      const user = userEvent.setup();
      if (change === 'assignment')
        await user.selectOptions(screen.getByLabelText(copy.entity), 'entity-1');
      await check(user, sheet);
      expect(read).toHaveBeenCalledOnce();

      if (change === 'marker') {
        const answer = holdResponse();
        await settle(bytes, new ArrayBuffer(3));
        marker({ ...staff, id: 'staff-peer' });
        await answer(response(staff));
        expect(await screen.findByTestId('staff-import-account-notice')).toBeVisible();
        // The ask failed without changing the selection.
        expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('previous.csv');
        expect(mocks.preview).not.toHaveBeenCalled();
        return;
      }
      if (change === 'remount') {
        // A real shell refresh replaces the opening and invalidates its pending copy.
        act(() => {
          mocks.refreshShell();
        });
      } else {
        await user.selectOptions(screen.getByLabelText(copy.entity), 'entity-2');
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
    await turnPage();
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
    await turnPage();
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
    await turnPage();
    await screen.findByTestId('staff-import-choose');
    expect(picker().files).toHaveLength(0);
    expect(picker().value).toBe('');
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
  });
});
