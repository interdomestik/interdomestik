import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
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
  rejected,
  renew,
  resume,
  settle,
  submission,
} from './StaffMemberImport.test-support';

// The faults of the second R-02. Every case was red on c8f7f4050. After a resume, a refusal or a
// changed session nothing earlier is shown or usable until a fresh answer confirms exactly it.
installScreenMocks();

const announced = () => screen.getByRole('status');
const picker = () => screen.getByLabelText<HTMLInputElement>(copy.file);

describe('B1: one reset for a changed session', () => {
  it('clears the native file input with the reducer, the focus and the live region', async () => {
    const user = await ready();
    await user.upload(picker(), file('synthetic-A.csv'));
    expect(picker().files).toHaveLength(1);
    await resume(imports({ viewer: 'viewer-2' }));
    expect(picker().files).toHaveLength(0);
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: copy.choose.title })).toHaveFocus();
    expect(announced()).toHaveTextContent(copy.note.sessionChanged);
  });

  it('clears it as well when only the chosen entity has ended', async () => {
    const user = await ready();
    await user.upload(picker(), file('synthetic-A.csv'));
    await resume(imports({ entities: [{ id: 'entity-2', name: 'Other' }] }));
    expect(picker().files).toHaveLength(0);
  });
});

describe('B3: a checked preview after a resume', () => {
  it('is confirmed by the server, not by the entity list', async () => {
    const user = await ready();
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    const renewal = deferred();
    mocks.preview.mockReturnValueOnce(renewal.promise);
    // The assignment behind the group ended; another one keeps the entity in the list.
    await resume(imports());
    expect(screen.queryByTestId('staff-import-eligible')).not.toBeVisible();
    await settle(renewal, failure('IMPORT_CONFLICT'));
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-import-result-conflict')).toBeVisible();
    expect(announced()).toHaveTextContent(copy.result.conflict.title);
  });

  it('starts its self-verification again when the server names other groups', async () => {
    const user = await ready();
    await check(user);
    await user.click(await screen.findByRole('checkbox'));
    const groups = [{ position: 1, rowCount: 3, label: { kind: 'broker' } }];
    mocks.preview.mockResolvedValueOnce(eligible({ proof: 'proof-2', groups }));
    await resume(imports());
    await waitFor(() => expect(screen.getByTestId('staff-import-eligible')).toBeVisible());
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('is not restored for a correction that the fresh page does not show', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await user.click(screen.getByTestId('staff-import-correct'));
    await check(user);
    await user.click(await screen.findByRole('checkbox'));
    await resume(imports({ submissions: [submission('list-newer')], hasMore: true }));
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(announced()).toHaveTextContent('could not be confirmed');
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});

describe('B4: a refusal', () => {
  it('hides file, entity and history until the scope is read again', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await check(user);
    mocks.submit.mockResolvedValueOnce(failure('UNAUTHORIZED'));
    mocks.list.mockResolvedValue(failure('SERVICE_UNAVAILABLE'));
    await confirm(user);
    const retry = await screen.findByTestId('staff-import-uncertain');
    expect(screen.getByText(copy.chosenFile.replace('{name}', 'list.csv'))).not.toBeVisible();
    expect(screen.getByTestId('staff-import-history-row')).not.toBeVisible();
    expect(screen.queryByRole('button', { name: copy.correct })).not.toBeInTheDocument();
    mocks.list.mockResolvedValue(imports());
    await user.click(within(retry).getByRole('button', { name: copy.retry }));
    expect(await screen.findByTestId('staff-import-result-refused')).toBeVisible();
  });
});

describe('an unresolved submission after a resume', () => {
  it('has its outcome checked again before its renewed proof can be used', async () => {
    const user = await ready();
    await lose(user);
    await renew(user);
    await screen.findByTestId('staff-import-eligible');
    await resume(imports());
    await waitFor(() => expect(mocks.outcome).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId('staff-import-result-stillUnknown')).toBeVisible();
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(announced()).toHaveTextContent(copy.result.stillUnknown.title);
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('announces that its renewed proof expired', async () => {
    const user = await ready();
    await lose(user);
    mocks.preview.mockResolvedValueOnce(eligible({ expiresAt: Date.now() + 300 }));
    await renew(user);
    await screen.findByTestId('staff-import-eligible');
    expect(await screen.findByTestId('staff-import-result-stillUnknown')).toBeVisible();
    expect(announced()).toHaveTextContent('has expired');
    expect(announced()).not.toHaveTextContent('Nothing was submitted');
  });
});
