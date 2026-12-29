import * as review from '@/features/admin/member-import/components/MemberImportReview.test-support';
import * as staff from '@/features/staff/member-import/components/StaffMemberImport.test-support';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import common from '@/messages/en/common.json';
import {
  admin,
  fetchViewer,
  htmlResponse,
  marker,
  response,
  staff as staffPerson,
} from '@/components/shell/account-tab-guard.test-support';
import { AccountTabGuard } from '@/components/shell/account-tab-guard';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { Activity, type ReactNode } from 'react';

staff.installScreenMocks();
review.installScreenMocks();

export function opening(kind: 'staff' | 'review', keepGuard = false, { fresh = false } = {}) {
  const person = kind === 'staff' ? staffPerson : admin;
  if (!fresh) marker(person);
  fetchViewer.mockImplementation(() => Promise.resolve(response(person)));
  const client = new QueryClient();
  const viewer = accountTabViewer(person);
  const page =
    kind === 'staff' ? staff.screenOf(undefined, 'en', undefined, viewer) : review.screenOf(viewer);
  const guard = (children: ReactNode) => (
    <AccountTabGuard viewer={viewer} landing="/en">
      {children}
    </AccountTabGuard>
  );
  const tree = (visible = true) => {
    const mode = visible ? 'visible' : 'hidden';
    const content = keepGuard ? (
      guard(<Activity mode={mode}>{page}</Activity>)
    ) : (
      <Activity mode={mode}>{guard(page)}</Activity>
    );
    return (
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={common}>
          {content}
        </NextIntlClientProvider>
      </QueryClientProvider>
    );
  };
  const view = render(tree());
  return { person, show: (visible: boolean) => view.rerender(tree(visible)) };
}

export const click = (id: string) => fireEvent.click(screen.getByTestId(id));
export const outage = () => htmlResponse('', 503);
export const warned = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
export const press = (doPress: () => void) =>
  act(() => {
    doPress();
    return Promise.resolve();
  });
export const chooseFile = (name = 'synthetic-A.csv') =>
  fireEvent.change(screen.getByLabelText(staff.copy.file), {
    target: { files: [staff.file(name)] },
  });

export async function staffControl(event: string): Promise<HTMLElement> {
  if (event === 'retry') return screen.findByRole('button', { name: staff.copy.retry });
  await screen.findByTestId('staff-member-import');
  if (event === 'page') return screen.getByRole('button', { name: staff.copy.history.next });
  chooseFile();
  if (event === 'check') return screen.getByTestId('staff-import-check');
  await press(() => click('staff-import-check'));
  fireEvent.click(await screen.findByRole('checkbox'));
  if (event === 'submit') return screen.getByTestId('staff-import-submit');
  staff.mocks.submit.mockRejectedValueOnce(new Error('lost'));
  staff.mocks.outcome.mockResolvedValue(staff.unknown);
  await press(() => click('staff-import-submit'));
  if (event === 'outcome') return screen.getByTestId('staff-import-check-outcome');
  if (event === 'leave') {
    await press(() => click('staff-import-choose-other'));
    return screen.getByTestId('staff-import-leave');
  }
  await press(() => click('staff-import-check-outcome'));
  if (event === 'renew') return screen.getByTestId('staff-import-renew');
  await press(() => click('staff-import-renew'));
  fireEvent.click(await screen.findByRole('checkbox'));
  return screen.getByTestId('staff-import-submit');
}

export async function reviewControl(event: string): Promise<HTMLElement> {
  if (event === 'retry') return screen.findByRole('button', { name: review.shared.retry });
  await screen.findByTestId('member-import-review');
  if (event === 'page') return screen.getByRole('button', { name: review.shared.history.next });
  if (event === 'open') {
    review.mocks.review.mockResolvedValueOnce(review.pending());
    return screen.getByTestId('import-review-open');
  }
  review.mocks.review.mockResolvedValueOnce(
    review.pending('ready', {
      expiresAt: event === 'reload' ? Date.now() : Date.now() + 600_000,
    })
  );
  await press(() => click('import-review-open'));
  if (event === 'reload') return screen.findByTestId('import-review-reload');
  await press(() => click('import-review-return'));
  fireEvent.click(screen.getByRole('radio', { name: review.reason }));
  if (event === 'confirm') return screen.getByTestId('import-review-confirm');
  review.mocks.decide.mockRejectedValueOnce(new Error('lost'));
  review.mocks.outcome.mockResolvedValue(review.unknown);
  await press(() => click('import-review-confirm'));
  if (event === 'outcome') return screen.getByTestId('import-review-check-outcome');
  if (event === 'leave') {
    await press(() => click('import-review-leave-open'));
    return screen.getByTestId('import-review-leave');
  }
  await press(() => click('import-review-check-outcome'));
  if (event === 'renew') return screen.getByTestId('import-review-renew');
  await press(() => click('import-review-renew'));
  return screen.getByTestId('import-review-confirm-again');
}

export function calls(kind: 'staff' | 'review') {
  const actions = kind === 'staff' ? staff.mocks : review.mocks;
  return Object.entries(actions).reduce(
    (count, [name, action]) => count + (name === 'refreshShell' ? 0 : action.mock.calls.length),
    0
  );
}

export { disarmAccountTabUnloadWarning } from '@/lib/account-tab-browser';
export { otherMember } from '@/components/shell/account-tab-guard.test-support';
export { admin, fetchViewer, htmlResponse, marker, response, review, staff, staffPerson };
