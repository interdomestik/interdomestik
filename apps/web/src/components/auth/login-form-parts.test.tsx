import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  fillAndSubmitCredentials,
  loginFormMocks as mocks,
  resetLoginFormHarness,
} from '@/test/login-form-harness';
import { LoginForm } from './login-form';

describe('sign-in presentation', () => {
  beforeEach(resetLoginFormHarness);

  it('announces a refused sign-in and stays silent before it', async () => {
    mocks.signInEmail.mockResolvedValue({ error: { message: 'Invalid credentials' } });
    render(<LoginForm />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fillAndSubmitCredentials();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Invalid credentials'));
  });

  it('has one main heading and offers membership and the way home outside the form', () => {
    render(<LoginForm />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Welcome Back');
    const form = screen.getByTestId('login-form');
    expect(form).toContainElement(screen.getByTestId('login-password'));
    expect(screen.getByTestId('login-password')).toHaveAttribute('name', 'password');
    for (const name of ['Register', 'Back to home']) {
      expect(form).not.toContainElement(screen.getByRole('link', { name }));
    }
    expect(form).toContainElement(screen.getByRole('link', { name: 'Forgot password?' }));
  });

  it('leaves for the password recovery by a document navigation in the page language', () => {
    render(<LoginForm />);
    // A client link would keep this form in the page beside the recovery form.
    expect(screen.getByRole('link', { name: 'Forgot password?' }).getAttribute('href')).toMatch(
      /^\/(sq|en|mk|sr|de)\/forgot-password$/
    );
  });
});
