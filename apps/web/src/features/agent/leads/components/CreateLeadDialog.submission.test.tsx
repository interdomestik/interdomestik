import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { hoisted, openAndFill, submit } from './CreateLeadDialog.test-support';

describe('CreateLeadDialog', () => {
  it('sends the confirmed lead, and the same lead again under the same key', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: false, code: 'INVALID_PAYLOAD' });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.generic');
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));

    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(first?.[0]).toMatchObject({
      leadKind: 'individual',
      email: 'arta@example.com',
      consentConfirmed: true,
      companyName: undefined,
    });
    expect(first?.[1]).toEqual(expect.any(String));
    expect(second?.[1]).toBe(first?.[1]);
    await waitFor(() => expect(hoisted.refresh).toHaveBeenCalled());
  });

  it.each(['FORBIDDEN', 'BRANCH_REQUIRED'])('shows a definite refusal for %s', async code => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: false, code });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('errors.generic');
    expect(screen.getByTestId('create-lead-form')).toBeInTheDocument();
    expect(hoisted.refresh).not.toHaveBeenCalled();
  });

  it('does not describe an internal server result as a definite refusal', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
    });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('errors.unconfirmed');
    expect(hoisted.refresh).not.toHaveBeenCalled();

    // The contact may already be saved, so the retry must carry the same request key.
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));
    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(second?.[1]).toBe(first?.[1]);
  });

  it('reports an unconfirmed save after a rejected action and retains the request key', async () => {
    let rejectSave!: (error: Error) => void;
    hoisted.createLeadAction.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectSave = reject;
      })
    );
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    expect(screen.getByTestId('lead-form-submit')).toBeDisabled();
    submit();
    expect(hoisted.createLeadAction).toHaveBeenCalledTimes(1);

    rejectSave(new Error('transport failed'));
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.unconfirmed');
    expect(screen.getByTestId('lead-form-submit')).toBeEnabled();
    expect(hoisted.refresh).not.toHaveBeenCalled();

    submit();
    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(first?.[1]).toEqual(expect.any(String));
    expect(second?.[1]).toBe(first?.[1]);
    await waitFor(() => expect(hoisted.refresh).toHaveBeenCalledOnce());
  });

  it('keeps the company fields through a change of kind and sends them only for a company', async () => {
    hoisted.createLeadAction.mockResolvedValue({ success: false, code: 'FORBIDDEN' });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-kind-company'));
    fireEvent.change(screen.getByTestId('lead-form-company'), {
      target: { value: 'Demo Sh.p.k.' },
    });
    fireEvent.change(screen.getByTestId('lead-form-team-size'), { target: { value: '11-25' } });
    fireEvent.click(screen.getByTestId('lead-form-kind-individual'));
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledOnce());
    expect(hoisted.createLeadAction.mock.calls[0]?.[0]).toMatchObject({
      companyName: undefined,
      teamSize: undefined,
    });
    await waitFor(() => expect(screen.getByTestId('lead-form-email')).toBeEnabled());
    fireEvent.click(screen.getByTestId('lead-form-kind-company'));
    expect(screen.getByTestId('lead-form-company')).toHaveValue('Demo Sh.p.k.');
    expect(screen.getByTestId('lead-form-team-size')).toHaveValue('11-25');
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));
    expect(hoisted.createLeadAction.mock.calls[1]?.[0]).toMatchObject({
      leadKind: 'company',
      companyName: 'Demo Sh.p.k.',
      teamSize: '11-25',
    });
    await waitFor(() => expect(screen.getByTestId('lead-form-email')).toBeEnabled());
  });

  it('explains a possible duplicate instead of a generic error', async () => {
    hoisted.createLeadAction.mockResolvedValue({ success: false, code: 'POSSIBLE_DUPLICATE' });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.duplicate');

    // The server refers one submission once per key: a repeat must not open a second review.
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));
    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(second?.[1]).toBe(first?.[1]);
  });

  it('keeps the registration refusal next to Save until the next submission', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: false, code: 'INVALID_PAYLOAD' });
    openAndFill(true);
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    const form = within(screen.getByTestId('create-lead-form'));
    const alert = await form.findByRole('alert');
    expect(alert).toHaveTextContent('errors.generic');
    expect(alert.nextElementSibling).toBe(form.getByTestId('lead-form-submit'));
    expect(hoisted.toastError).not.toHaveBeenCalled();

    fireEvent.change(form.getByTestId('lead-form-phone'), { target: { value: '+38344111223' } });
    expect(form.getByRole('alert')).toBe(alert);
    submit();
    expect(form.queryByRole('alert')).not.toBeInTheDocument();
    await screen.findByRole('dialog', { name: 'saved' });
  });

  it('links to the returned contact and removes the link when registering again', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: true, data: { leadId: 'saved 1' } });
    openAndFill(true);
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    const dialog = within(await screen.findByRole('dialog', { name: 'saved' }));
    expect(dialog.getByRole('link', { name: 'followUps.openLead' })).toHaveAttribute(
      'href',
      '/agent/leads?selected=saved+1'
    );
    fireEvent.click(dialog.getByRole('button', { name: 'again' }));
    expect(dialog.queryByRole('link', { name: 'followUps.openLead' })).not.toBeInTheDocument();
    expect(dialog.getByTestId('lead-form-firstname')).toHaveFocus();
  });

  it('offers another registration after a success without a contact id', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: true, data: {} });
    openAndFill(true);
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    const dialog = within(await screen.findByRole('dialog', { name: 'saved' }));
    expect(dialog.getByRole('button', { name: 'again' })).toBeVisible();
    expect(dialog.queryByRole('link', { name: 'followUps.openLead' })).not.toBeInTheDocument();
  });

  it('keeps the form closed to edits and open on screen while the contact is being saved', async () => {
    let finish!: (result: { success: boolean }) => void;
    hoisted.createLeadAction.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    const form = screen.getByTestId('create-lead-form');
    const fields = form.querySelectorAll('input, select, textarea, button');
    expect(fields.length).toBeGreaterThan(8);
    fields.forEach(field => expect(field).toBeDisabled());
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByTestId('create-lead-form')).toBeInTheDocument();

    finish({ success: true });
    await waitFor(() => expect(screen.queryByTestId('create-lead-form')).not.toBeInTheDocument());
    expect(hoisted.refresh).toHaveBeenCalledOnce();
  });
});
