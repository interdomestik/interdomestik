import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import de from '@/messages/de/agent-claims.json';
import en from '@/messages/en/agent-claims.json';
import mk from '@/messages/mk/agent-claims.json';
import sq from '@/messages/sq/agent-claims.json';
import sr from '@/messages/sr/agent-claims.json';
import { VehicleTransitionEvidence } from './vehicle-transition-evidence';

vi.unmock('next-intl');
const h = vi.hoisted(() => ({ save: vi.fn(), refresh: vi.fn() }));
vi.mock('@/actions/staff-claims/transition-evidence', () => ({
  recordVehicleTransitionEvidence: h.save,
  invalidateVehicleTransitionEvidence: h.save,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: h.refresh }) }));
const version = `document-sha256:${'a'.repeat(64)}`;
const documents = [{ id: 'document-1', name: 'Scanned valuation.pdf', version }];
const messages = { en, sq, mk, sr, de };

function mount(props: Partial<Parameters<typeof VehicleTransitionEvidence>[0]> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <VehicleTransitionEvidence claimId="claim-1" documents={documents} evidence={[]} {...props} />
    </NextIntlClientProvider>
  );
}

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

describe('vehicle transition evidence form', () => {
  it.each(Object.entries(messages))(
    'labels the two source/attestation forms in %s',
    (locale, catalogue) => {
      render(
        <NextIntlClientProvider locale={locale} messages={catalogue}>
          <VehicleTransitionEvidence claimId="claim-1" documents={documents} evidence={[]} />
        </NextIntlClientProvider>
      );
      const copy = catalogue['agent-claims'].claims.vehicleEvidence;
      expect(screen.getAllByLabelText(copy.source_document)).toHaveLength(2);
      expect(screen.getByLabelText(copy.valuation_attestation)).toBeRequired();
      expect(screen.getByLabelText(copy.consent_attestation)).toBeRequired();
      expect(screen.getByRole('form', { name: copy.service_consent })).toBeInTheDocument();
    }
  );

  it('requires attestation and sends only document, shown version, kind and claim identifiers', async () => {
    h.save.mockResolvedValue({ success: true, data: { evidenceId: 'proof-1' } });
    mount();
    const form = screen.getByRole('form', { name: 'Reviewed valuation' });
    fireEvent.change(within(form).getByRole('combobox'), { target: { value: 'document-1' } });
    fireEvent.submit(form);
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.click(within(form).getByRole('checkbox'));
    fireEvent.submit(form);
    await waitFor(() => expect(h.refresh).toHaveBeenCalledOnce());
    expect(h.save).toHaveBeenCalledExactlyOnceWith({
      action: 'record',
      claimId: 'claim-1',
      kind: 'vehicle_valuation_delta',
      documentId: 'document-1',
      documentVersion: version,
      attested: true,
    });
    expect(screen.getByRole('status')).toHaveTextContent('Evidence saved.');
  });

  it('records the signed paper consent with the separate consent command', async () => {
    h.save.mockResolvedValue({ success: true, data: { evidenceId: 'proof-2' } });
    mount();
    const form = screen.getByRole('form', { name: 'Signed service consent' });
    fireEvent.change(within(form).getByRole('combobox'), { target: { value: 'document-1' } });
    fireEvent.click(within(form).getByRole('checkbox'));
    fireEvent.submit(form);
    await waitFor(() =>
      expect(h.save).toHaveBeenCalledExactlyOnceWith({
        action: 'record',
        claimId: 'claim-1',
        kind: 'service_consent',
        documentId: 'document-1',
        documentVersion: version,
        attested: true,
      })
    );
  });

  it('invalidates a recorded proof without supplying a status or actor', async () => {
    h.save.mockResolvedValue({ success: true, data: { evidenceId: 'proof-1' } });
    mount({
      evidence: [
        { id: 'proof-1', kind: 'vehicle_valuation_delta', documentId: 'document-1', stale: false },
      ],
    });
    expect(screen.queryByRole('form', { name: 'Reviewed valuation' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Invalidate evidence' }));
    await waitFor(() =>
      expect(h.save).toHaveBeenCalledExactlyOnceWith({
        action: 'invalidate',
        claimId: 'claim-1',
        evidenceId: 'proof-1',
      })
    );
    expect(screen.getByRole('status')).toHaveTextContent('Evidence invalidated.');
  });

  it('says a proof is stale when its document changed after review and offers only invalidation', async () => {
    h.save.mockResolvedValue({ success: true, data: { evidenceId: 'proof-1' } });
    mount({
      evidence: [
        { id: 'proof-1', kind: 'vehicle_valuation_delta', documentId: 'document-1', stale: true },
      ],
    });
    expect(screen.getByText(en['agent-claims'].claims.vehicleEvidence.stale)).toBeInTheDocument();
    expect(screen.queryByText('Evidence recorded')).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Reviewed valuation' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Invalidate evidence' }));
    await waitFor(() =>
      expect(h.save).toHaveBeenCalledExactlyOnceWith({
        action: 'invalidate',
        claimId: 'claim-1',
        evidenceId: 'proof-1',
      })
    );
  });

  it('shows an active row without a document as unverifiable and offers only its invalidation', async () => {
    h.save.mockResolvedValue({ success: true, data: { evidenceId: 'legacy-1' } });
    mount({
      evidence: [{ id: 'legacy-1', kind: 'service_consent', documentId: null, stale: true }],
    });
    expect(screen.getByText(en['agent-claims'].claims.vehicleEvidence.stale)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Signed service consent' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Invalidate evidence' }));
    await waitFor(() =>
      expect(h.save).toHaveBeenCalledExactlyOnceWith({
        action: 'invalidate',
        claimId: 'claim-1',
        evidenceId: 'legacy-1',
      })
    );
  });

  it('offers only documents that carry a version to attest', () => {
    mount({
      documents: [
        { id: 'document-1', name: 'Scanned valuation.pdf', version },
        { id: 'document-2', name: 'Unfinished upload.pdf', version: null },
      ],
    });
    const form = screen.getByRole('form', { name: 'Reviewed valuation' });
    expect(
      within(form)
        .getAllByRole('option')
        .map(option => option.textContent)
    ).toEqual(['Choose a finalized document', 'Scanned valuation.pdf']);
    mount({ documents: [{ id: 'document-2', name: 'Unfinished upload.pdf', version: null }] });
    expect(
      screen.getAllByText(en['agent-claims'].claims.vehicleEvidence.no_documents)
    ).not.toHaveLength(0);
  });

  it('stops duplicate submits and renders a generic failure without server details', async () => {
    let reject!: (reason: Error) => void;
    h.save.mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        })
    );
    mount();
    const form = screen.getByRole('form', { name: 'Reviewed valuation' });
    fireEvent.change(within(form).getByRole('combobox'), { target: { value: 'document-1' } });
    fireEvent.click(within(form).getByRole('checkbox'));
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(h.save).toHaveBeenCalledOnce();
    expect(within(form).getByRole('button')).toBeDisabled();
    await act(async () => {
      reject(new Error('private database details'));
      await Promise.resolve();
    });
    expect(screen.getByRole('alert')).toHaveTextContent('The evidence could not be saved.');
    expect(screen.queryByText('private database details')).not.toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it.each(['documents', 'evidence'] as const)(
    'offers no mutations after a failed %s read',
    prop => {
      mount({ [prop]: null });
      expect(screen.getByRole('alert')).toHaveTextContent('The evidence could not be loaded.');
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(screen.queryByRole('form')).not.toBeInTheDocument();
    }
  );

  const retryHref = '/en/staff/claims/claim-1?correspondencePage=2&evidencePage=3';

  it.each(['documents', 'evidence'] as const)(
    'offers a same-case full-page reload link after a failed %s read',
    prop => {
      mount({ [prop]: null, retryHref, retryLabel: 'Try again' });
      expect(screen.getByRole('alert')).toHaveTextContent('The evidence could not be loaded.');
      const retry = screen.getByRole('link', { name: 'Try again' });
      expect(retry).toHaveAttribute('href', retryHref);
      expect(retry.getAttribute('href')).not.toContain('#');
      expect(retry).toHaveClass('min-h-11', 'min-w-11', 'focus-visible:ring-2');
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(screen.queryByRole('form')).not.toBeInTheDocument();
    }
  );

  it('shows one alert and one reload link when both reads fail', () => {
    mount({ documents: null, evidence: null, retryHref, retryLabel: 'Try again' });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Try again' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', retryHref);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('keeps the read-failure alert without a link when no reload target is supplied', () => {
    mount({ evidence: null });
    expect(screen.getByRole('alert')).toHaveTextContent('The evidence could not be loaded.');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows no reload link after successful reads', () => {
    mount({ retryHref, retryLabel: 'Try again' });
    expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Reviewed valuation' })).toBeInTheDocument();
  });
});
