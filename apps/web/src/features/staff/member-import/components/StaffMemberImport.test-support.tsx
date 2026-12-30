import { fetchViewer, response, staff } from '@/components/shell/account-tab-guard.test-support';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import type { useStaffImport } from '../use-staff-import';
import messages from '@/messages/en/sponsors.json';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  preview: vi.fn(),
  submit: vi.fn(),
  outcome: vi.fn(),
  refreshShell: vi.fn(),
}));
vi.mock('@/actions/member-import/staff', () => ({
  listStaffImports: mocks.list,
  previewAssignedImport: mocks.preview,
  submitMemberImport: mocks.submit,
  getStaffImportOutcome: mocks.outcome,
}));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ refresh: mocks.refreshShell }) }));
// The real catalogue and formatter, so a missing key or a false sentence fails here.
vi.mock('next-intl', importActual => importActual());

import {
  PersonalImportScreen,
  resetImportScreen,
  pageList,
} from '@/components/membership/member-import-screen.test-support';
export { deferred, settle } from '@/components/membership/member-import-screen.test-support';
import { StaffMemberImport } from './StaffMemberImport';

const current = vi.hoisted(() => ({ page: () => undefined as void }));
vi.mock('../use-staff-import', async importActual => {
  const actual = await importActual<typeof import('../use-staff-import')>();
  return {
    useStaffImport(expected: string): ReturnType<typeof useStaffImport> {
      const result = actual.useStaffImport(expected);
      current.page = () => result.act({ type: 'page', page: result.state.scope.pages });
      return result;
    },
  };
});

export const copy = messages.sponsors.memberImportStaff;
export const file = (name = 'list.csv', content = 'a,b') =>
  new File([content], name, { type: 'text/csv' });
export const rejected = {
  listId: 'list-rejected',
  entity: 'entity-1',
  label: { kind: 'broker' },
  position: 1,
  total: 1,
  rowCount: 1,
  submittedAt: '2026-12-20T09:00:00.000Z',
  verifiedAt: '2026-12-20T09:00:00.000Z',
  recorded: 'submitted',
  current: 'rejected',
  correctable: true,
};
export const submission = (listId = 'list-1', current = 'pending') => ({
  ...rejected,
  listId,
  current,
  correctable: false,
});
export const imports = (patch = {}) => ({
  success: true,
  data: {
    viewer: 'viewer-1',
    entities: [{ id: 'entity-1', name: 'Entity' }],
    submissions: [] as unknown[],
    hasMore: false,
    ...patch,
  },
});
export const eligible = (patch = {}) => ({
  success: true,
  data: {
    viewer: 'viewer-1',
    status: 'eligible',
    key: 'key-1',
    intent: 'intent-1',
    proof: 'proof-1',
    expiresAt: Date.now() + 600_000,
    groups: [{ position: 1, rowCount: 2, label: { kind: 'direct' } }],
    ...patch,
  },
});
export const recorded = (current = 'pending', patch = {}) => ({
  success: true,
  data: {
    viewer: 'viewer-1',
    status: 'recorded',
    lists: [{ listId: 'list-1', recorded: 'submitted', current }],
    ...patch,
  },
});
export const unknown = { success: true, data: { viewer: 'viewer-1', status: 'unknown' } };
export const formatErrors = (lines: unknown[]) => ({
  success: true,
  data: { viewer: 'viewer-1', status: 'format', preview: { ok: false, lines } },
});
export const failure = (code: string) => ({ success: false, error: 'x', code });
export const fields = (form: FormData) =>
  Object.fromEntries([...form].filter(([name]) => name !== 'file')) as Record<string, string>;
export type User = ReturnType<typeof userEvent.setup>;

export async function clickStaffControl(user: User, testId: string) {
  const control = await screen.findByTestId(testId);
  const summary = control.closest('details:not([open])')?.querySelector('summary');
  if (summary) await user.click(summary);
  await user.click(control);
}

export const screenOf = (
  key?: string,
  locale = 'en',
  catalogue = messages,
  expected = accountTabViewer(staff)
) => (
  <NextIntlClientProvider locale={locale} timeZone="Europe/Skopje" messages={catalogue}>
    <StaffMemberImport key={key} expected={expected} />
  </NextIntlClientProvider>
);
export function Personal(props: Readonly<{ first: string; next: string }>) {
  return (
    <PersonalImportScreen {...props} refreshShell={mocks.refreshShell}>
      {person => <StaffMemberImport key={person} expected={accountTabViewer(staff)} />}
    </PersonalImportScreen>
  );
}
export async function ready() {
  const user = userEvent.setup();
  render(screenOf());
  await screen.findByTestId('staff-member-import');
  return user;
}
export async function check(user: User, upload = file()) {
  await user.upload(screen.getByLabelText(copy.file), upload);
  await user.click(screen.getByTestId('staff-import-check'));
}
export async function confirm(user: User) {
  await user.click(await screen.findByRole('checkbox', { name: copy.verify }));
  await user.click(screen.getByTestId('staff-import-submit'));
}
/** A submission whose answer was lost, up to the first recovery card. */
export async function lose(user: User, upload = file()) {
  mocks.submit.mockRejectedValueOnce(new Error('connection lost'));
  mocks.outcome.mockResolvedValue(unknown);
  await check(user, upload);
  await confirm(user);
  await screen.findByTestId('staff-import-result-unknown');
}
/** After `lose`: one outcome check without a result, then the renewal it offers. */
export async function renew(user: User) {
  await user.click(screen.getByTestId('staff-import-check-outcome'));
  await screen.findByTestId('staff-import-result-stillUnknown');
  await user.click(screen.getByTestId('staff-import-renew'));
}

/**
 * The file dialog closes with a file. The browser shows that file in the field, whatever the screen
 * makes of it.
 */
export function arrive(field: HTMLInputElement, chosen: File) {
  let shown = `C:\\fakepath\\${chosen.name}`;
  Object.defineProperty(field, 'value', {
    get: () => shown,
    set: (next: string) => {
      shown = next;
    },
    configurable: true,
  });
  fireEvent.change(field, { target: { files: [chosen] } });
}

export const turnPage = (answer?: unknown) => pageList(mocks.list, current.page, answer);

export function installScreenMocks() {
  beforeEach(() => {
    fetchViewer.mockImplementation(() => Promise.resolve(response(staff)));
    resetImportScreen('staff', mocks);
    mocks.list.mockResolvedValue(imports());
    mocks.preview.mockResolvedValue(eligible());
    mocks.submit.mockResolvedValue(recorded());
  });
}

export { mocks };
