import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ preview: vi.fn() }));
vi.mock('@/actions/member-import/preview', () => ({ previewMemberImportFormat: mocks.preview }));
vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) =>
    `${namespace}.${key}${values ? JSON.stringify(values) : ''}`,
}));

import { MemberImportPreview } from './MemberImportPreview';

const csv = () => new File(['a,b'], 'list.csv', { type: 'text/csv' });
const NS = 'sponsors.memberImportTemplate';

async function submitWithFile(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(screen.getByLabelText(`${NS}.page.fileLabel`), csv());
  await user.click(screen.getByRole('button', { name: `${NS}.page.submit` }));
}

// jsdom's FormData ignores the file list that user-event attaches to an input, so the test adds
// the chosen file the way a browser's form submission does.
const RealFormData = globalThis.FormData;
class BrowserLikeFormData extends RealFormData {
  constructor(form?: HTMLFormElement, submitter?: HTMLElement | null) {
    super(form, submitter);
    form?.querySelectorAll<HTMLInputElement>('input[type="file"]').forEach(input => {
      const [chosen] = Array.from(input.files ?? []);
      if (chosen) this.set(input.name, chosen);
    });
  }
}

describe('MemberImportPreview', () => {
  beforeEach(() => {
    // Not every mock: the setup's window width is one of them, and the result reads it.
    mocks.preview.mockReset();
    vi.stubGlobal('FormData', BrowserLikeFormData);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts idle: a labelled file field, a submit button and no result', () => {
    render(<MemberImportPreview />);
    const input = screen.getByLabelText(`${NS}.page.fileLabel`);
    expect(input).toHaveAccessibleDescription(`${NS}.page.fileHelp`);
    expect(screen.getByRole('button', { name: `${NS}.page.submit` })).toBeEnabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks for a file without calling the action', async () => {
    const user = userEvent.setup();
    render(<MemberImportPreview />);
    await user.click(screen.getByRole('button', { name: `${NS}.page.submit` }));
    expect(await screen.findByTestId('member-import-no-file')).toBeVisible();
    const input = screen.getByLabelText(`${NS}.page.fileLabel`);
    expect(input).toHaveFocus();
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(`${NS}.page.noFile ${NS}.page.fileHelp`);
    expect(mocks.preview).not.toHaveBeenCalled();

    await user.upload(input, csv());
    expect(screen.queryByTestId('member-import-no-file')).not.toBeInTheDocument();
    expect(input).toBeValid();
  });

  it('shows pending until the action completes, then announces the valid result and focuses it', async () => {
    const user = userEvent.setup();
    let finish: (value: unknown) => void = () => undefined;
    mocks.preview.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    render(<MemberImportPreview />);
    await submitWithFile(user);

    expect(await screen.findByTestId('member-import-pending')).toHaveTextContent(
      `${NS}.page.pending`
    );
    expect(screen.getByRole('button', { name: `${NS}.page.submit` })).toBeDisabled();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();

    await act(() => {
      finish({ success: true, data: { preview: { ok: true, version: 1, rowCount: 3 } } });
      return Promise.resolve();
    });
    const heading = await screen.findByRole('heading', { level: 2, name: `${NS}.check.title` });
    expect(heading).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(
      `${NS}.check.valid{"version":1,"count":3}`
    );
    expect(screen.queryByTestId('member-import-pending')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: `${NS}.page.submit` })).toBeEnabled();
  });

  it('reports an oversized file as a limit issue without sending it', async () => {
    const user = userEvent.setup();
    render(<MemberImportPreview />);
    const big = new File(['x'.repeat(2 * 1024 * 1024)], 'big.csv', { type: 'text/csv' });
    await user.upload(screen.getByLabelText(`${NS}.page.fileLabel`), big);
    await user.click(screen.getByRole('button', { name: `${NS}.page.submit` }));
    const group = await screen.findByRole('group', { name: `${NS}.check.fileIssue` });
    expect(within(group).getByRole('listitem')).toHaveTextContent(`${NS}.errors.limit`);
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('groups file and row issues by physical line', async () => {
    const user = userEvent.setup();
    mocks.preview.mockResolvedValue({
      success: true,
      data: {
        preview: {
          ok: false,
          lines: [
            { line: 1, issues: [{ code: 'header' }] },
            { line: 3, issues: [{ code: 'field', field: 'email' }, { code: 'duplicate' }] },
          ],
        },
      },
    });
    render(<MemberImportPreview />);
    await submitWithFile(user);

    const group = await screen.findByRole('group', { name: `${NS}.check.fileIssue` });
    expect(within(group).getByRole('listitem')).toHaveTextContent(`${NS}.errors.header`);
    const table = screen.getByRole('table', { name: `${NS}.check.caption` });
    const row = within(table)
      .getByRole('rowheader', { name: `${NS}.check.line 3` })
      .closest('tr');
    const items = within(row as HTMLElement).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(`${NS}.fields.email: ${NS}.errors.field`);
    expect(items[1]).toHaveTextContent(`${NS}.errors.duplicate`);
    expect(within(table).queryByText(`${NS}.check.line 1`)).not.toBeInTheDocument();
  });

  it.each([
    [
      'a failure result',
      () => mocks.preview.mockResolvedValue({ success: false, code: 'FORBIDDEN' }),
    ],
    ['a thrown error', () => mocks.preview.mockRejectedValue(new Error('network'))],
  ])('reports %s as an error that can be retried', async (_name, arrange) => {
    const user = userEvent.setup();
    arrange();
    render(<MemberImportPreview />);
    await submitWithFile(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(`${NS}.page.error`);
    expect(alert).toHaveFocus();

    mocks.preview.mockResolvedValue({
      success: true,
      data: { preview: { ok: true, version: 1, rowCount: 1 } },
    });
    await submitWithFile(user);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await screen.findByRole('heading', { level: 2 })).toBeInTheDocument();
  });
});
