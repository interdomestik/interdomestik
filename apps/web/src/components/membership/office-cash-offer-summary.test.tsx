import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { OfficeCashOfferSummary } from './office-cash-offer-summary';

const labels = {
  title: 'Office cash offer',
  amount: 'Amount',
  termsVersion: 'Terms version',
  fiscalReference: 'Fiscal register reference',
  series: 'Series',
  number: 'Number',
  missingFiscalReference: 'Fiscal register reference is missing.',
};

const offer = {
  amountText: '1,250.00 MKD',
  termsVersion: 'terms-2026-01',
  fiscalReference: { series: 'TEST-SK', number: '0042' },
};

function expectField(summary: HTMLElement, label: string, value: string) {
  const term = within(summary).getByText(label, { selector: 'dt' });
  const definition = term.nextElementSibling;
  const valueElement = within(summary).getByText(value);

  expect(definition).toHaveProperty('tagName', 'DD');
  expect(definition).toContainElement(valueElement);
}

describe('OfficeCashOfferSummary', () => {
  it('heads the offer and fiscal details in order and pairs each label with its value', () => {
    render(<OfficeCashOfferSummary labels={labels} {...offer} />);

    const summary = screen.getByRole('region', { name: labels.title });
    expect(within(summary).getAllByRole('heading')).toEqual([
      within(summary).getByRole('heading', { level: 2, name: labels.title }),
      within(summary).getByRole('heading', { level: 3, name: labels.fiscalReference }),
    ]);
    expectField(summary, labels.amount, offer.amountText);
    expectField(summary, labels.termsVersion, offer.termsVersion);
    expectField(summary, labels.series, offer.fiscalReference.series);
    expectField(summary, labels.number, '0042');
    expect(within(summary).queryByText(labels.missingFiscalReference)).not.toBeInTheDocument();
  });

  it('shows the missing fiscal reference while keeping the offer visible', () => {
    render(<OfficeCashOfferSummary labels={labels} {...offer} fiscalReference={null} />);

    const summary = screen.getByRole('region', { name: labels.title });
    expect(within(summary).getByText(labels.missingFiscalReference)).toBeVisible();
    expectField(summary, labels.amount, offer.amountText);
    expectField(summary, labels.termsVersion, offer.termsVersion);
    expect(within(summary).queryByText(labels.series)).not.toBeInTheDocument();
    expect(within(summary).queryByText(labels.number)).not.toBeInTheDocument();
  });

  it('replaces the displayed offer and clears the fiscal values when the reference is lost', () => {
    const { rerender } = render(<OfficeCashOfferSummary labels={labels} {...offer} />);
    const replacement = {
      amountText: '1,500.00 MKD',
      termsVersion: 'terms-2026-02',
      fiscalReference: { series: 'TEST-BT', number: '0083' },
    };

    rerender(<OfficeCashOfferSummary labels={labels} {...replacement} />);

    const summary = screen.getByRole('region', { name: labels.title });
    expectField(summary, labels.amount, replacement.amountText);
    expectField(summary, labels.termsVersion, replacement.termsVersion);
    expectField(summary, labels.series, replacement.fiscalReference.series);
    expectField(summary, labels.number, replacement.fiscalReference.number);
    expect(within(summary).queryByText(offer.amountText)).not.toBeInTheDocument();
    expect(within(summary).queryByText(offer.termsVersion)).not.toBeInTheDocument();
    expect(within(summary).queryByText(offer.fiscalReference.series)).not.toBeInTheDocument();
    expect(within(summary).queryByText(offer.fiscalReference.number)).not.toBeInTheDocument();

    rerender(<OfficeCashOfferSummary labels={labels} {...replacement} fiscalReference={null} />);

    expectField(summary, labels.amount, replacement.amountText);
    expectField(summary, labels.termsVersion, replacement.termsVersion);
    expect(within(summary).getByText(labels.missingFiscalReference)).toBeVisible();
    expect(within(summary).queryByText(replacement.fiscalReference.series)).not.toBeInTheDocument();
    expect(within(summary).queryByText(replacement.fiscalReference.number)).not.toBeInTheDocument();
  });

  it('adds no keyboard tab stops between surrounding controls', async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Previous</button>
        <OfficeCashOfferSummary labels={labels} {...offer} />
        <button type="button">Next</button>
      </>
    );

    await user.tab();
    expect(screen.getByRole('button', { name: 'Previous' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  });
});
