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

  describe('the attestation is bound to the document and digest ticked', () => {
    const newer = `document-sha256:${'b'.repeat(64)}`;
    const second = {
      id: 'document-2',
      name: 'Other scan.pdf',
      version: `document-sha256:${'c'.repeat(64)}`,
    };
    function view(props: Partial<Parameters<typeof VehicleTransitionEvidence>[0]>) {
      return (
        <NextIntlClientProvider locale="en" messages={en}>
          <VehicleTransitionEvidence
            claimId="claim-1"
            documents={documents}
            evidence={[]}
            {...props}
          />
        </NextIntlClientProvider>
      );
    }
    const valuation = () => screen.getByRole('form', { name: 'Reviewed valuation' });

    it('resets the box when a refresh brings a newer digest of the selected document', async () => {
      h.save.mockResolvedValue({ success: true, data: { evidenceId: 'proof-1' } });
      const { rerender } = render(view({}));
      fireEvent.change(within(valuation()).getByRole('combobox'), {
        target: { value: 'document-1' },
      });
      fireEvent.click(within(valuation()).getByRole('checkbox'));
      expect(within(valuation()).getByRole('checkbox')).toBeChecked();
      // Another save refreshes the page: the same document now carries a newer digest.
      rerender(view({ documents: [{ ...documents[0], version: newer }] }));
      expect(within(valuation()).getByRole('checkbox')).not.toBeChecked();
      fireEvent.submit(valuation());
      expect(h.save).not.toHaveBeenCalled();
      fireEvent.click(within(valuation()).getByRole('checkbox'));
      fireEvent.submit(valuation());
      await waitFor(() =>
        expect(h.save).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            documentId: 'document-1',
            documentVersion: newer,
            attested: true,
          })
        )
      );
    });

    it('resets the box when the selected document changes and sends the ticked pair', async () => {
      h.save.mockResolvedValue({ success: true, data: { evidenceId: 'proof-1' } });
      render(view({ documents: [...documents, second] }));
      const select = within(valuation()).getByRole('combobox');
      fireEvent.change(select, { target: { value: 'document-1' } });
      fireEvent.click(within(valuation()).getByRole('checkbox'));
      fireEvent.change(select, { target: { value: 'document-2' } });
      expect(within(valuation()).getByRole('checkbox')).not.toBeChecked();
      fireEvent.submit(valuation());
      expect(h.save).not.toHaveBeenCalled();
      fireEvent.click(within(valuation()).getByRole('checkbox'));
      fireEvent.submit(valuation());
      await waitFor(() =>
        expect(h.save).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ documentId: 'document-2', documentVersion: second.version })
        )
      );
    });

    it('keeps the box unchecked for the other kind after one kind was saved and refreshed', () => {
      const { rerender } = render(view({}));
      const consent = () => screen.getByRole('form', { name: 'Signed service consent' });
      fireEvent.change(within(consent()).getByRole('combobox'), {
        target: { value: 'document-1' },
      });
      fireEvent.click(within(consent()).getByRole('checkbox'));
      rerender(
        view({
          documents: [{ ...documents[0], version: newer }],
          evidence: [
            {
              id: 'proof-1',
              kind: 'vehicle_valuation_delta',
              documentId: 'document-1',
              stale: false,
            },
          ],
        })
      );
      expect(within(consent()).getByRole('checkbox')).not.toBeChecked();
    });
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
    await act(async () => reject(new Error('private database details')));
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
});
