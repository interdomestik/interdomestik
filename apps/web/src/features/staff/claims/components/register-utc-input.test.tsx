import { action, copy, set, show, submit } from './claim-case-register.test-support';
import mk from '@/messages/mk/staff-correspondence.json';
import sq from '@/messages/sq/staff-correspondence.json';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RegisterInput } from './case-register-controls';
import { ClaimAuthoritiesPanel } from './ClaimAuthoritiesPanel';
import { ClaimCaseFieldsPanel } from './ClaimCaseFieldsPanel';
import { ClaimCorrespondenceForm } from './ClaimCorrespondenceForm';
import { ClaimCorrespondenceList } from './ClaimCorrespondenceList';
import { ClaimRecipientObservationForm } from './ClaimRecipientObservationForm';
import { claimId, documents, occurredAt, outbound } from './claim-case-register.test-fixture';

vi.mock('@/actions/staff-claims/recipient-proof', () => ({
  correctCorrespondenceObservation: vi.fn(),
  recordCorrespondenceObservation: vi.fn(),
}));

// Typed form flows run near the 5 s default under CI load; each wait stays well inside this.
vi.setConfig({ testTimeout: 10_000 });

const label = 'Event (UTC)';
const local = (dateTime: string) => copy.utcInputLocalPreview.replace('{dateTime}', dateTime);
const shownLocal = () => screen.queryByTestId('register-utc-local');
const control = (defaultValue?: string) => (
  <RegisterInput type="datetime-local" step="any" label={label} defaultValue={defaultValue} />
);
const fields = {
  otherVehicleCountryCode: null,
  insuranceProofReference: null,
  outsideHandlingParty: null,
  coverageVerificationStatus: 'not_checked' as const,
  caseFollowUpAt: null,
};

afterEach(() => vi.useRealTimers());

describe('the local time of a UTC control', () => {
  it.each([
    ['winter, one hour', '2026-01-15T12:30', '01/15/2026 13:30'],
    ['summer, two hours', '2026-07-15T12:30', '07/15/2026 14:30'],
    ['before midnight, the next day', '2026-12-31T23:30', '01/01/2027 00:30'],
    ['before midnight in summer, the next day', '2026-07-15T22:30', '07/16/2026 00:30'],
    ['spring, the last minute before the change', '2026-03-29T00:59', '03/29/2026 01:59'],
    ['spring, the hour from 02:00 does not exist', '2026-03-29T01:00', '03/29/2026 03:00'],
    ['autumn, 02:30 for the first time', '2026-10-25T00:30', '10/25/2026 02:30'],
    ['autumn, 02:30 for the second time', '2026-10-25T01:30', '10/25/2026 02:30'],
    ['autumn, after the change', '2026-10-25T02:00', '10/25/2026 03:00'],
  ])('%s', (_case, utc, expected) => {
    show(control());
    set(label, utc);
    expect(shownLocal()).toHaveTextContent(local(expected));
    expect(screen.getByLabelText(label)).toHaveValue(utc);
  });

  it('follows every change and is absent for an empty, incomplete or impossible value', () => {
    show(control());
    expect(shownLocal()).not.toBeInTheDocument();
    for (const value of ['', '2026-07-15', '2026-02-30T10:00', '2026-07-15T25:00']) {
      set(label, '2026-01-15T12:30');
      expect(shownLocal()).toHaveTextContent(local('01/15/2026 13:30'));
      set(label, value);
      expect(shownLocal()).not.toBeInTheDocument();
    }
  });

  it('shows an initial value, also with seconds, and follows a reset of the form', () => {
    show(<form data-testid="form">{control('2026-01-02T14:30:49.125')}</form>);
    expect(shownLocal()).toHaveTextContent(local('01/02/2026 15:30'));
    set(label, '2026-07-15T12:30');
    expect(shownLocal()).toHaveTextContent(local('07/15/2026 14:30'));
    act(() => screen.getByTestId<HTMLFormElement>('form').reset());
    expect(shownLocal()).toHaveTextContent(local('01/02/2026 15:30'));
  });

  it('announces politely once typing has paused, not at each change', () => {
    vi.useFakeTimers();
    const { container } = show(control());
    const live = container.querySelector('[aria-live]')!;
    expect(live).toHaveAttribute('aria-live', 'polite');
    set(label, '2026-07-15T12:30');
    act(() => vi.advanceTimersByTime(900));
    set(label, '2026-07-15T12:31');
    act(() => vi.advanceTimersByTime(900));
    expect(shownLocal()).toHaveTextContent(local('07/15/2026 14:31'));
    expect(live).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(100));
    expect(live).toHaveTextContent(local('07/15/2026 14:31'));
    set(label, '');
    expect(live).toBeEmptyDOMElement();
  });

  it('announces the local time of a value that stands from the start', () => {
    vi.useFakeTimers();
    const { container } = show(control('2026-01-02T14:30:49.125'));
    const live = container.querySelector('[aria-live]')!;
    expect(live).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(1000));
    expect(live).toHaveTextContent(local('01/02/2026 15:30'));
  });

  it('waits again when another instant shows the same local time', () => {
    vi.useFakeTimers();
    const { container } = show(control());
    const live = container.querySelector('[aria-live]')!;
    set(label, '2026-10-25T00:30');
    act(() => vi.advanceTimersByTime(850));
    set(label, '2026-10-25T01:30');
    act(() => vi.advanceTimersByTime(900));
    expect(live).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(100));
    expect(live).toHaveTextContent(local('10/25/2026 02:30'));
  });

  it.each([
    ['sq', sq, 'Data dhe ora lokale: 15.07.2026 14:30'],
    ['mk', mk, 'Локален датум и време: 15.07.2026 14:30'],
  ])('speaks the language of the page: %s', (locale, messages, expected) => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        {control('2026-07-15T12:30')}
      </NextIntlClientProvider>
    );
    expect(shownLocal()).toHaveTextContent(expected);
    expect(screen.getByLabelText(label)).toHaveAccessibleDescription(
      messages['staff-correspondence'].utcInputHelp
    );
  });
});

describe('the forms of the register', () => {
  it('leaves the help off a control that is no date-time', () => {
    show(<RegisterInput label="Version" />);
    expect(screen.getByLabelText('Version')).not.toHaveAccessibleDescription();
  });

  it('describes every UTC control under its unchanged name', () => {
    show(
      <>
        <ClaimCaseFieldsPanel claimId={claimId} canWrite fields={fields} />
        <ClaimAuthoritiesPanel claimId={claimId} canWrite authorities={[]} documents={documents} />
        <ClaimCorrespondenceForm
          claimId={claimId}
          authorities={[]}
          documents={[]}
          entries={[]}
          maxSharedDocuments={20}
        />
        <ClaimCorrespondenceList claimId={claimId} canWrite entries={[outbound]} documents={[]} />
        <ClaimRecipientObservationForm
          claimId={claimId}
          correspondenceId={outbound.id}
          inboundPilot={false}
          onSaved={vi.fn()}
          onCancel={vi.fn()}
          onFailure={vi.fn()}
          externalError={false}
        />
      </>
    );
    const names = [
      copy.caseFields.caseFollowUpUtc,
      copy.authorities.grantedUtc,
      copy.authorities.expiresUtc,
      copy.entry.occurredUtc,
      copy.list.followUpUtc,
      copy.proof.eventAt,
    ];
    for (const name of names) {
      expect(screen.getByLabelText(name, { exact: true })).toHaveAccessibleDescription(
        copy.utcInputHelp
      );
    }
    expect(document.querySelectorAll('input[type="datetime-local"]')).toHaveLength(names.length);
  });

  it('follows the saved case field and sends the typed UTC value as it is', async () => {
    const view = show(<ClaimCaseFieldsPanel claimId={claimId} canWrite fields={fields} />);
    set(copy.caseFields.caseFollowUpUtc, '2026-07-15T22:30');
    expect(shownLocal()).toHaveTextContent(local('07/16/2026 00:30'));
    submit(copy.caseFields.save);
    await waitFor(() =>
      expect(action.fields).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ caseFollowUpAt: '2026-07-15T22:30:00.000Z' })
      )
    );
    const saved = { ...fields, caseFollowUpAt: occurredAt };
    view.rerender(<ClaimCaseFieldsPanel claimId={claimId} canWrite fields={saved} />);
    expect(shownLocal()).toHaveTextContent(local('01/02/2026 13:30'));
  });

  it('takes the local time away when a saved contact empties its form', async () => {
    show(
      <ClaimCorrespondenceForm
        claimId={claimId}
        authorities={[]}
        documents={[]}
        entries={[]}
        maxSharedDocuments={20}
      />
    );
    const form = within(screen.getByRole('form', { name: copy.entry.title }));
    fireEvent.change(form.getByLabelText(copy.entry.directionLabel), {
      target: { value: 'inbound' },
    });
    set(copy.entry.occurredUtc, '2026-01-02T12:30');
    set(copy.entry.organisation, 'Synthetic insurer');
    set(copy.entry.body, 'Synthetic reply');
    expect(shownLocal()).toHaveTextContent(local('01/02/2026 13:30'));
    submit(copy.entry.record);
    await waitFor(() => expect(action.inbound).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByLabelText(copy.entry.occurredUtc)).toHaveValue(''));
    expect(shownLocal()).not.toBeInTheDocument();
  });
});
