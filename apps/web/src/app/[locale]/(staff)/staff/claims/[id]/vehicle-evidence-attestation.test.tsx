import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en/agent-claims.json';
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

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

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

  it('never brings a stored tick back: original document, restored digest, reopened form', async () => {
    h.save.mockResolvedValue({ success: true, data: { evidenceId: 'proof-1' } });
    const original = [documents[0], second];
    const { rerender } = render(view({ documents: original }));
    const select = () => within(valuation()).getByRole('combobox');
    const box = () => within(valuation()).getByRole('checkbox');
    fireEvent.change(select(), { target: { value: 'document-1' } });
    fireEvent.click(box());
    // Away and back to the original document: a fresh tick is needed.
    fireEvent.change(select(), { target: { value: 'document-2' } });
    fireEvent.change(select(), { target: { value: 'document-1' } });
    expect(box()).not.toBeChecked();
    fireEvent.click(box());
    // A refresh changes the digest and a later one restores the original digest.
    rerender(view({ documents: [{ ...documents[0], version: newer }, second] }));
    rerender(view({ documents: original }));
    expect(box()).not.toBeChecked();
    fireEvent.submit(valuation());
    expect(h.save).not.toHaveBeenCalled();
    // Record, then revoke, then reopen: the form starts empty and unchecked.
    fireEvent.change(select(), { target: { value: 'document-1' } });
    fireEvent.click(box());
    fireEvent.submit(valuation());
    await waitFor(() => expect(h.save).toHaveBeenCalledOnce());
    const recorded = [
      {
        id: 'proof-1',
        kind: 'vehicle_valuation_delta' as const,
        documentId: 'document-1',
        stale: false,
      },
    ];
    rerender(view({ documents: original, evidence: recorded }));
    expect(screen.queryByRole('form', { name: 'Reviewed valuation' })).not.toBeInTheDocument();
    rerender(view({ documents: original, evidence: [] }));
    expect(select()).toHaveValue('');
    expect(box()).not.toBeChecked();
  });

  it('shows the placeholder when the selected document becomes ineligible and attests the other', async () => {
    h.save.mockResolvedValue({ success: true, data: { evidenceId: 'proof-1' } });
    const { rerender } = render(view({ documents: [documents[0], second] }));
    fireEvent.change(within(valuation()).getByRole('combobox'), {
      target: { value: 'document-1' },
    });
    rerender(view({ documents: [second] }));
    expect(within(valuation()).getByRole('combobox')).toHaveValue('');
    fireEvent.change(within(valuation()).getByRole('combobox'), {
      target: { value: 'document-2' },
    });
    fireEvent.click(within(valuation()).getByRole('checkbox'));
    expect(within(valuation()).getByRole('checkbox')).toBeChecked();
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
