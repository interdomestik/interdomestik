import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NO_FEE_EVIDENCE_REASON_CODES } from '@interdomestik/domain-claims/staff-claims/types';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import deAgent from '@/messages/de/agent-claims.json';
import enAgent from '@/messages/en/agent-claims.json';
import mkAgent from '@/messages/mk/agent-claims.json';
import sqAgent from '@/messages/sq/agent-claims.json';
import srAgent from '@/messages/sr/agent-claims.json';

import { ClaimActionPanelProvider } from './context';
import { getNoFeeEvidenceReasonOptions } from './no-fee-evidence-helpers';
import { NoFeeEvidenceSection } from './no-fee-evidence-section';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  saveNoFeeEvidence: vi.fn(),
}));

vi.unmock('next-intl');
vi.mock('@/actions/staff-claims.core', () => ({ saveNoFeeEvidence: mocks.saveNoFeeEvidence }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const CATALOGUES = { de: deAgent, en: enAgent, mk: mkAgent, sq: sqAgent, sr: srAgent } as const;
type Locale = keyof typeof CATALOGUES;

type SectionProps = React.ComponentProps<typeof NoFeeEvidenceSection>;

function Section(props: SectionProps) {
  const t = useTranslations('agent-claims.claims');
  return (
    <ClaimActionPanelProvider
      value={{
        claimId: 'claim-1',
        isPending: false,
        startTransition: callback => callback(),
        t,
        tStatus: t,
      }}
    >
      <NoFeeEvidenceSection {...props} />
    </ClaimActionPanelProvider>
  );
}

function renderSection(
  locale: Locale = 'en',
  props: SectionProps = { canRecord: true, recordedEvidence: null }
) {
  render(
    <NextIntlClientProvider
      locale={locale}
      messages={{ 'agent-claims': CATALOGUES[locale]['agent-claims'] }}
      timeZone="UTC"
    >
      <Section {...props} />
    </NextIntlClientProvider>
  );
  return CATALOGUES[locale]['agent-claims'].claims.staff_actions.no_fee;
}

function chooseAndConfirm(copy: ReturnType<typeof renderSection>, reasonCode: string) {
  fireEvent.change(screen.getByRole('combobox', { name: copy.reason_label }), {
    target: { value: reasonCode },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: copy.confirm_label }));
}

function keyPaths(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object') return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key)
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('NoFeeEvidenceSection', () => {
  it('offers exactly the domain reason codes', () => {
    const options = getNoFeeEvidenceReasonOptions(key => key);
    expect(options.map(option => option.value)).toEqual([...NO_FEE_EVIDENCE_REASON_CODES]);

    const copy = renderSection();
    const select = screen.getByRole('combobox', { name: copy.reason_label });
    const values = Array.from(select.querySelectorAll('option'))
      .map(option => option.getAttribute('value'))
      .filter(Boolean);
    expect(values).toEqual([...NO_FEE_EVIDENCE_REASON_CODES]);
  });

  it('keeps the same no-fee keys in every locale', () => {
    const expected = keyPaths(enAgent['agent-claims'].claims.staff_actions.no_fee).sort();
    for (const catalogue of Object.values(CATALOGUES)) {
      const actions = catalogue['agent-claims'].claims.staff_actions;
      expect(keyPaths(actions.no_fee).sort()).toEqual(expected);
      expect(actions.success.no_fee_saved).toEqual(expect.any(String));
    }
  });

  it('saves only after a reason is chosen and confirmed, then shows the result', async () => {
    mocks.saveNoFeeEvidence.mockResolvedValueOnce({
      success: true,
      data: {
        reasonCode: 'not_billable_under_recovery_scope',
        documentedAt: '2026-12-01T10:00:00.000Z',
      },
    });
    const copy = renderSection();
    const save = screen.getByRole('button', { name: copy.save });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByRole('combobox', { name: copy.reason_label }), {
      target: { value: 'not_billable_under_recovery_scope' },
    });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: copy.confirm_label }));
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() => {
      expect(screen.getByTestId('staff-no-fee-evidence-result')).toHaveTextContent(
        `${copy.reasons.not_billable_under_recovery_scope} (01/12/2026, 10:00 UTC)`
      );
    });
    expect(mocks.saveNoFeeEvidence).toHaveBeenCalledWith({
      claimId: 'claim-1',
      reasonCode: 'not_billable_under_recovery_scope',
    });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it('shows the recorded reason and date read for the assignee', () => {
    const copy = renderSection('en', {
      canRecord: true,
      recordedEvidence: { reasonCode: 'no_recovery', documentedAt: '2026-11-30T08:15:00.000Z' },
    });
    expect(screen.getByTestId('staff-no-fee-evidence-result')).toHaveTextContent(
      `${copy.reasons.no_recovery} (30/11/2026, 08:15 UTC)`
    );
  });

  it('hides a locally saved summary as soon as assignment is revoked with an unchanged null prop', async () => {
    const evidence = {
      reasonCode: 'no_recovery' as const,
      documentedAt: '2026-12-01T10:00:00.000Z',
    };
    mocks.saveNoFeeEvidence.mockResolvedValueOnce({ success: true, data: evidence });
    const view = (canRecord: boolean) => (
      <NextIntlClientProvider
        locale="en"
        messages={{ 'agent-claims': enAgent['agent-claims'] }}
        timeZone="UTC"
      >
        <Section canRecord={canRecord} recordedEvidence={null} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(view(true));
    const copy = enAgent['agent-claims'].claims.staff_actions.no_fee;
    chooseAndConfirm(copy, 'no_recovery');
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    await waitFor(() => expect(screen.getByTestId('staff-no-fee-evidence-result')).toBeVisible());

    rerender(view(false));
    expect(screen.queryByTestId('staff-no-fee-evidence-result')).not.toBeInTheDocument();
    expect(screen.queryByText(/01\/12\/2026/)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-no-fee-evidence-locked')).toBeVisible();

    rerender(view(true));
    expect(screen.queryByTestId('staff-no-fee-evidence-result')).not.toBeInTheDocument();
  });

  it('never renders a supplied saved summary for a non-assignee', () => {
    renderSection('en', {
      canRecord: false,
      recordedEvidence: { reasonCode: 'no_recovery', documentedAt: '2026-12-01T10:00:00.000Z' },
    });
    expect(screen.queryByTestId('staff-no-fee-evidence-result')).not.toBeInTheDocument();
    expect(screen.queryByText(/01\/12\/2026/)).not.toBeInTheDocument();
  });

  it('offers no recording controls to staff who are not the assignee', () => {
    const copy = renderSection('en', { canRecord: false, recordedEvidence: null });
    expect(screen.getByTestId('staff-no-fee-evidence-locked')).toHaveTextContent(
      copy.assignee_only
    );
    expect(screen.queryByRole('combobox', { name: copy.reason_label })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: copy.save })).not.toBeInTheDocument();
    expect(mocks.saveNoFeeEvidence).not.toHaveBeenCalled();
  });

  it.each(['sq', 'mk', 'en', 'sr', 'de'] as const)(
    'shows localized refusals by failure code in %s',
    async locale => {
      mocks.saveNoFeeEvidence
        .mockResolvedValueOnce({ success: false, code: 'NOT_FOUND', error: 'Not found' })
        .mockResolvedValueOnce({ success: false, code: 'FORBIDDEN', error: 'Forbidden' })
        .mockResolvedValueOnce({
          success: false,
          code: 'INTERNAL_SERVER_ERROR',
          error: 'Internal Server Error',
        });
      const copy = renderSection(locale);

      for (const expected of [
        copy.errors.access_denied,
        copy.errors.unauthorized,
        copy.errors.save_failed,
      ]) {
        chooseAndConfirm(copy, 'no_recovery');
        fireEvent.click(screen.getByRole('button', { name: copy.save }));
        await waitFor(() => {
          expect(screen.getByRole('alert')).toHaveTextContent(expected);
        });
        // The confirmation stays ticked after a refusal; untick so the next round re-confirms.
        fireEvent.click(screen.getByRole('checkbox', { name: copy.confirm_label }));
      }
      expect(screen.queryByTestId('staff-no-fee-evidence-result')).not.toBeInTheDocument();
      expect(mocks.refresh).not.toHaveBeenCalled();
    }
  );
});
