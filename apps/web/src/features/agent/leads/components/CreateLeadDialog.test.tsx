import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { hoisted, locale, notices, openAndFill, submit } from './CreateLeadDialog.test-support';
import { CreateLeadDialog } from './CreateLeadDialog';

describe('CreateLeadDialog', () => {
  it.each(['sq', 'en', 'sr', 'mk', 'de'] as const)(
    'shows the privacy request address with the %s notice',
    currentLocale => {
      locale.current = currentLocale;
      openAndFill();
      const notice = screen.getByTestId('lead-form-notice');
      expect(notice).toHaveTextContent(notices[currentLocale]);
      expect(screen.getByRole('link', { name: 'privacy@interdomestik.com' })).toHaveAttribute(
        'href',
        'mailto:privacy@interdomestik.com'
      );
    }
  );

  it('keeps submit disabled and sends nothing until the agent confirms the notice', () => {
    openAndFill();
    expect(screen.getByTestId('lead-form-notice')).toHaveTextContent('notice.body');
    expect(screen.getByTestId('lead-form-submit')).toBeDisabled();
    submit();
    expect(hoisted.createLeadAction).not.toHaveBeenCalled();
  });

  it('uses the same fields and blocks submission without consent when embedded', () => {
    render(<CreateLeadDialog inline />);
    expect(screen.getAllByTestId('create-lead-form')).toHaveLength(1);
    expect(screen.getByTestId('lead-form-email')).toBeRequired();
    expect(screen.getByTestId('lead-form-phone')).toBeRequired();
    expect(screen.getByTestId('lead-form-notice')).toHaveTextContent('notice.body');
    expect(screen.getByTestId('lead-form-submit')).toBeDisabled();
    submit();
    expect(hoisted.createLeadAction).not.toHaveBeenCalled();
  });

  it('starts registration with the required fields and refuses submission without consent', () => {
    openAndFill(true);
    const form = screen.getByTestId('create-lead-form');
    const firstInputs = [...form.querySelectorAll('input')].slice(0, 4);
    expect(firstInputs.map(input => input.name)).toEqual([
      'firstName',
      'lastName',
      'phone',
      'email',
    ]);
    firstInputs.forEach(input => expect(input).toBeRequired());
    expect(screen.getByTestId('lead-form-details')).not.toHaveAttribute('open');
    expect(screen.getByTestId('lead-form-notice')).toHaveTextContent('notice.body');
    expect(screen.getByText('notice.attestation')).toBeInTheDocument();
    expect(screen.getByTestId('lead-form-submit')).toBeDisabled();
    submit();
    expect(hoisted.createLeadAction).not.toHaveBeenCalled();
  });

  it('shows company fields and the company notice only for a company lead', () => {
    openAndFill();
    expect(screen.getByTestId('lead-form-company')).toBeDisabled();
    expect(screen.getByTestId('lead-form-company')).not.toBeVisible();
    fireEvent.click(screen.getByTestId('lead-form-kind-company'));
    expect(screen.getByTestId('lead-form-company')).toBeRequired();
    expect(screen.getByTestId('lead-form-company')).toBeEnabled();
    expect(screen.getByTestId('lead-form-company')).toBeVisible();
    expect(screen.getByTestId('lead-form-notice')).toHaveTextContent('notice.company');
  });
});
