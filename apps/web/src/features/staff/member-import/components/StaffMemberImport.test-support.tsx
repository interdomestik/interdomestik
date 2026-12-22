import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  preview: vi.fn(),
  submit: vi.fn(),
  outcome: vi.fn(),
}));
vi.mock('@/actions/member-import/staff', () => ({
  listStaffImports: mocks.list,
  previewAssignedImport: mocks.preview,
  submitMemberImport: mocks.submit,
  getStaffImportOutcome: mocks.outcome,
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) =>
    `${namespace}.${key}${values ? JSON.stringify(values) : ''}`,
}));

import { StaffMemberImport } from './StaffMemberImport';

export const NS = 'sponsors.memberImportStaff';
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
export const imports = (patch = {}) => ({
  success: true,
  data: {
    entities: [{ id: 'entity-1', name: 'Entity' }],
    submissions: [],
    hasMore: false,
    ...patch,
  },
});
export const eligible = (patch = {}) => ({
  success: true,
  data: {
    status: 'eligible',
    key: 'key-1',
    intent: 'intent-1',
    proof: 'proof-1',
    expiresAt: Date.now() + 600_000,
    groups: [{ position: 1, rowCount: 2, label: { kind: 'direct' } }],
    ...patch,
  },
});
export const recorded = (current = 'pending') => ({
  success: true,
  data: { status: 'recorded', lists: [{ listId: 'list-1', recorded: 'submitted', current }] },
});
export const failure = (code: string) => ({ success: false, error: 'x', code });
export const fields = (form: FormData) =>
  Object.fromEntries([...form].filter(([name]) => name !== 'file')) as Record<string, string>;
export function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise(done => {
    resolve = done;
  });
  return { promise, resolve };
}

export type User = ReturnType<typeof userEvent.setup>;
export async function ready() {
  const user = userEvent.setup();
  render(<StaffMemberImport />);
  await screen.findByTestId('staff-member-import');
  return user;
}
export async function check(user: User, upload = file()) {
  await user.upload(screen.getByLabelText(`${NS}.file`), upload);
  await user.click(screen.getByTestId('staff-import-check'));
}
export async function confirm(user: User) {
  await user.click(await screen.findByRole('checkbox', { name: `${NS}.verify` }));
  await user.click(screen.getByTestId('staff-import-submit'));
}

/** Answers a pending request and lets React finish the update. */
export const settle = (request: ReturnType<typeof deferred>, value: unknown) =>
  act(() => {
    request.resolve(value);
    return Promise.resolve();
  });

export function installScreenMocks() {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.list.mockResolvedValue(imports());
    mocks.preview.mockResolvedValue(eligible());
    mocks.submit.mockResolvedValue(recorded());
  });
}

export { mocks };
