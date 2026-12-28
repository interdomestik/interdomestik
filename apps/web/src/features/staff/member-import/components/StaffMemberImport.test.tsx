import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  clickStaffControl,
  check,
  copy,
  deferred,
  failure,
  fields,
  file,
  formatErrors,
  imports,
  installScreenMocks,
  mocks,
  ready,
  rejected,
  turnPage,
  screenOf,
  settle,
  submission,
} from './StaffMemberImport.test-support';

installScreenMocks();

const two = [
  { id: 'entity-1', name: 'Entity' },
  { id: 'entity-2', name: 'Second' },
];
const returned = imports({ submissions: [rejected] });
describe('assignments and history', () => {
  it('shows loading, then one assigned entity as a fact and an empty history', async () => {
    const answer = deferred();
    mocks.list.mockReturnValue(answer.promise);
    render(screenOf());
    expect(screen.getByTestId('staff-import-loading')).toHaveAttribute('aria-busy', 'true');
    await settle(answer, imports());
    expect(within(screen.getByTestId('staff-import-choose')).getByText('Entity')).toBeVisible();
    expect(screen.queryByLabelText(copy.entity)).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-import-history-empty')).toBeVisible();
  });

  it('names whom to ask when there is no assignment, and shows no file field', async () => {
    mocks.list.mockResolvedValue(imports({ entities: [] }));
    await ready();
    expect(screen.getByTestId('staff-import-no-assignment')).toHaveTextContent(
      copy.noAssignmentHelp
    );
    expect(screen.queryByLabelText(copy.file)).not.toBeInTheDocument();
  });

  it.each([
    ['an error', () => mocks.list.mockRejectedValueOnce(new Error('network')), 'error'],
    ['a refusal', () => mocks.list.mockResolvedValueOnce(failure('NOT_FOUND')), 'refused'],
    [
      'an answer without a viewer tag',
      () => mocks.list.mockResolvedValueOnce(imports({ viewer: undefined })),
      'error',
    ],
  ])('reports %s and can retry', async (_name, arrange, state) => {
    arrange();
    const user = userEvent.setup();
    render(screenOf());
    const card = await screen.findByTestId(`staff-import-${state}`);
    await user.click(within(card).getByRole('button', { name: copy.retry }));
    expect(await screen.findByTestId('staff-member-import')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: copy.choose.title })).toHaveFocus();
  });

  it('returns the focus to the retry control when the retry fails too', async () => {
    mocks.list.mockRejectedValue(new Error('offline'));
    const user = userEvent.setup();
    render(screenOf());
    const button = await screen.findByRole('button', { name: copy.retry });
    expect(button).not.toHaveFocus();
    await user.click(button);
    await waitFor(() => expect(screen.getByRole('button', { name: copy.retry })).toHaveFocus());
  });

  it('pages through the own history', async () => {
    mocks.list.mockResolvedValueOnce(imports({ submissions: [submission()], hasMore: true }));
    const user = await ready();
    mocks.list.mockResolvedValueOnce(imports({ submissions: [submission('list-2', 'approved')] }));
    await user.click(screen.getByRole('button', { name: copy.history.next }));
    await waitFor(() =>
      expect(screen.getByTestId('staff-import-history-row')).toHaveTextContent(copy.status.approved)
    );
    expect(mocks.list).toHaveBeenLastCalledWith({ page: 2 });
    expect(screen.getByRole('button', { name: copy.history.next })).toBeDisabled();
  });
});

describe('selection', () => {
  it('asks for a file at its own field', async () => {
    const user = await ready();
    await clickStaffControl(user, 'staff-import-check');
    const field = screen.getByLabelText(copy.file);
    expect(field).toHaveFocus();
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription(expect.stringContaining(copy.noFile));
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('needs a choice between several entities', async () => {
    mocks.list.mockResolvedValue(imports({ entities: two }));
    const user = await ready();
    expect(screen.getByTestId('staff-import-check')).toBeDisabled();
    await user.selectOptions(screen.getByLabelText(copy.entity), 'entity-2');
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    expect(fields(mocks.preview.mock.calls[0][1])).toEqual({ mode: 'new', entity: 'entity-2' });
  });

  it('starts a correction from the returned list and sends that list with the request', async () => {
    mocks.list.mockResolvedValue(returned);
    const user = await ready();
    await clickStaffControl(user, 'staff-import-correct');
    const card = screen.getByTestId('staff-import-choose');
    expect(card).toHaveTextContent(copy.correction);
    expect(card).toHaveTextContent(copy.rejectedHelp);
    await check(user);
    expect(await screen.findByTestId('staff-import-eligible')).toHaveTextContent(copy.correction);
    expect(fields(mocks.preview.mock.calls[0][1])).toEqual({
      mode: 'new',
      entity: 'entity-1',
      predecessor: 'list-rejected',
    });
  });

  // jsdom has no layout: this holds the two conditions, a browser measurement showed their effect.
  it('never breaks a column heading of the group table inside a word', async () => {
    const user = await ready();
    await check(user);
    const card = await screen.findByTestId('staff-import-eligible');
    expect(within(card).getByRole('table')).not.toHaveClass('table-fixed');
    const headings = within(card).getAllByRole('columnheader');
    expect(headings).toHaveLength(3);
    for (const heading of headings) expect(heading).toHaveClass('[overflow-wrap:normal]');
  });

  it('shows the groups in the table that the keyboard can scroll', async () => {
    const user = await ready();
    await check(user);
    const card = await screen.findByTestId('staff-import-eligible');
    const scroller = within(card).getByRole('region', { name: copy.eligible.caption });
    expect(within(scroller).getByRole('table', { name: copy.eligible.caption })).toBeVisible();
  });

  it('can turn a correction back into a new list', async () => {
    mocks.list.mockResolvedValue(returned);
    const user = await ready();
    await clickStaffControl(user, 'staff-import-correct');
    await user.click(screen.getByTestId('staff-import-cancel-correction'));
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    expect(fields(mocks.preview.mock.calls[0][1])).not.toHaveProperty('predecessor');
  });

  it('keeps the file chosen while the closing file dialog reads the scope again', async () => {
    await ready();
    const field = screen.getByLabelText(copy.file);
    const answer = deferred();
    mocks.list.mockReturnValueOnce(answer.promise);
    const page = turnPage();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    // The browser reports the file to the field whose dialog it was, after that field was replaced.
    expect(field).not.toBeInTheDocument();
    fireEvent.change(field, { target: { files: [file('late.csv')] } });
    await settle(answer, imports());
    await page;
    expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('late.csv');
  });

  it('forgets the file when the assignment ends', async () => {
    const user = await ready();
    await user.upload(screen.getByLabelText(copy.file), file());
    await turnPage(imports({ entities: [] }));
    await turnPage(imports());
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
  });
});

describe('the format check', () => {
  it('refuses an oversized file unsent, as a file problem and not as one bad row', async () => {
    const user = await ready();
    await check(user, file('big.csv', 'x'.repeat(2 * 1024 * 1024 - 16 * 1024 + 1)));
    const card = await screen.findByTestId('staff-import-blocked');
    expect(card).toHaveTextContent('big.csv');
    expect(card).toHaveTextContent(copy.blocked.file);
    expect(card).not.toHaveTextContent('Number of rows');
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('replaces the form with cell-free diagnostics by line, and leads back to it', async () => {
    mocks.preview.mockResolvedValue(
      formatErrors([{ line: 3, issues: [{ code: 'field', field: 'email' }, { code: 'expired' }] }])
    );
    const user = await ready();
    await check(user);
    const card = await screen.findByTestId('staff-import-blocked');
    expect(within(card).getByRole('heading', { level: 2 })).toHaveFocus();
    expect(within(card).getByTestId('staff-import-issue-line')).toHaveTextContent('3');
    expect(within(card).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByLabelText(copy.file)).not.toBeInTheDocument();
    await user.click(within(card).getByTestId('staff-import-choose-other'));
    expect(screen.getByLabelText(copy.file)).toBeInTheDocument();
  });

  it.each([
    ['SERVICE_UNAVAILABLE', 'unavailable'],
    ['NOT_FOUND', 'refused'],
    ['INTERNAL_SERVER_ERROR', 'failed'],
  ])('explains a check answered with %s in the form', async (code, shown) => {
    mocks.preview.mockResolvedValue(failure(code));
    const user = await ready();
    await check(user);
    expect(await screen.findByTestId(`staff-import-result-${shown}`)).toBeVisible();
    expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('list.csv');
  });
});

describe('the view on a phone', () => {
  // F14 section 3 changed the second half: a return that ends a check shows the card from its start
  // (StaffMemberImport.rules.test.tsx). A return that ends nothing still moves nothing.
  it('starts at the card after an action, and stays where it is after a plain return', async () => {
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function start(this: Element, options) {
      expect(options).toEqual({ block: 'start' });
      shown.push(this);
    };
    const user = await ready();
    expect(shown).toHaveLength(0);
    await act(() => {
      fireEvent.focus(window);
      return Promise.resolve();
    });
    expect(shown).toHaveLength(0);
    await check(user);
    const heading = within(await screen.findByTestId('staff-import-eligible')).getByRole('heading');
    expect(heading).toHaveFocus();
    expect(shown.at(-1)).toBe(heading);
  });

  it('puts the check directly after the file, before the list of fields', async () => {
    const user = await ready();
    await user.upload(screen.getByLabelText(copy.file), file());
    const fields = screen.getByText(copy.templateFields);
    const button = screen.getByTestId('staff-import-check');
    expect(button.compareDocumentPosition(fields)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe('after an explicit page change', () => {
  it('ends the check, keeps the file, and moves the lost focus to the card', async () => {
    const user = await ready();
    await check(user);
    await user.click(await screen.findByRole('checkbox'));
    const answer = deferred();
    mocks.list.mockReturnValueOnce(answer.promise);
    const page = turnPage();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('staff-import-eligible')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('list.csv');
    expect(screen.getByRole('status')).toHaveTextContent(copy.refreshing);
    await settle(answer, imports());
    await page;
    expect(screen.getByTestId('staff-import-note-checkCleared')).toBeVisible();
    expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('list.csv');
    expect(screen.getByRole('heading', { name: copy.choose.title })).toHaveFocus();
  });

  it('shows only a retry when the scope cannot be read, and the file after it', async () => {
    const user = await ready();
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    await turnPage(failure('SERVICE_UNAVAILABLE'));
    expect(screen.queryByTestId('staff-import-eligible')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('list.csv');
    mocks.list.mockResolvedValue(imports());
    await user.click(
      within(screen.getByTestId('staff-import-error')).getByRole('button', { name: copy.retry })
    );
    expect(await screen.findByTestId('staff-import-chosen-file')).toHaveTextContent('list.csv');
  });

  it('says that the session changed, moves the focus there and refreshes the shell', async () => {
    const user = await ready();
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    mocks.list.mockResolvedValue(imports({ viewer: 'viewer-2' }));
    await turnPage();
    expect(await screen.findByTestId('staff-import-note-sessionChanged')).toBeVisible();
    expect(screen.getByRole('heading', { name: copy.choose.title })).toHaveFocus();
    expect(mocks.refreshShell).toHaveBeenCalledOnce();
  });
});
