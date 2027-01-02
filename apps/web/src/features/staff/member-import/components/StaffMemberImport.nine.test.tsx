import messages from '@/messages/en/sponsors.json';
import { screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import {
  check,
  clickStaffControl,
  copy,
  installScreenMocks,
  mocks,
  ready,
} from './StaffMemberImport.test-support';

// The answers to a sheet with the nine approved columns: a format check, never a submission.
installScreenMocks();

const template = messages.sponsors.memberImportTemplate;
const nine = (preview: object) => ({
  success: true,
  data: { viewer: 'viewer-1', status: 'format', preview: { version: 2, ...preview } },
});

async function answered(preview: object, testId: string) {
  mocks.preview.mockResolvedValueOnce(nine(preview));
  const user = await ready();
  await check(user);
  const card = await screen.findByTestId(testId);
  expect(within(card).getByRole('heading', { level: 2 })).toHaveFocus();
  expect(card).toHaveTextContent(template.check.title);
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
  return { user, card };
}

it('calls a clean sheet checked for its format only, and leads back to the form', async () => {
  const { user, card } = await answered({ ok: true, rowCount: 3 }, 'staff-import-format-checked');
  expect(card).toHaveTextContent(
    template.check.valid.replace('{version}', '2').replace('{count}', '3')
  );
  expect(card).toHaveTextContent(template.page.guard);
  expect(screen.queryByTestId('staff-import-blocked')).not.toBeInTheDocument();
  await user.click(within(card).getByTestId('staff-import-choose-other'));
  expect(screen.getByLabelText(copy.file)).toBeInTheDocument();
});

it('names every faulty line with its columns and its reason', async () => {
  const lines = [
    {
      line: 2,
      issues: [
        { code: 'NAME_INVALID', columns: ['first_name', 'last_name'] },
        { code: 'EMAIL_DUPLICATE_IN_SHEET', columns: ['email'] },
      ],
    },
    { line: 5, issues: [{ code: 'ROW_SHAPE_INVALID', columns: [] }] },
  ];
  const { card } = await answered({ ok: false, lines }, 'staff-import-blocked');
  expect(card).toHaveTextContent(template.check.invalid.replace('{count}', '2'));
  const shown = within(card).getAllByTestId('staff-import-issue-line');
  expect(shown.map(line => line.textContent)).toEqual(['Line 2', 'Line 5']);
  const issues = within(card).getAllByRole('listitem');
  expect(issues.map(issue => issue.textContent)).toEqual([
    `first_name · last_name: ${template.errors.field}`,
    `email: ${template.errors.duplicate}`,
    template.errors.shape,
  ]);
});

it.each([
  ['FILE_INVALID', template.errors.encoding],
  ['FILE_EMPTY', template.errors.empty],
  ['FILE_LIMIT', template.errors.limit],
])('tells %s as a problem of the whole file', async (code, text) => {
  const { card } = await answered({ ok: false, file: code }, 'staff-import-blocked');
  expect(card).toHaveTextContent(copy.blocked.file);
  expect(within(card).getByRole('listitem')).toHaveTextContent(text);
  expect(within(card).queryByTestId('staff-import-issue-line')).not.toBeInTheDocument();
});

it('shows the nine column names beside the older template', async () => {
  const user = await ready();
  await clickStaffControl(user, 'staff-import-nine-header');
  expect(screen.getByTestId('staff-import-nine-header')).toHaveTextContent(
    'first_name · last_name · email · member_type · company_code · company_name · contract_number · paid_until · language'
  );
});
