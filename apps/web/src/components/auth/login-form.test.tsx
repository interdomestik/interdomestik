import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  loginFormMocks as mocks,
  resetLoginFormHarness,
  fillAndSubmitCredentials,
  setLoginFormLocation,
} from '@/test/login-form-harness';
import { LoginForm } from './login-form';

describe('LoginForm', () => {
  beforeEach(resetLoginFormHarness);

  it('renders the login form correctly', () => {
    render(<LoginForm />);

    expect(screen.getByText('Welcome Back')).toBeInTheDocument();
    expect(screen.getByText('Sign in to continue')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByText('Remember me')).toBeInTheDocument();
    expect(screen.getByText('Sign In')).toBeInTheDocument();
    expect(screen.getByText('Forgot password?')).toBeInTheDocument();
    expect(screen.getByText('Register')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
    expect(screen.queryByText('GitHub')).not.toBeInTheDocument();
  });

  it('renders GitHub OAuth entry when enabled', () => {
    render(<LoginForm githubOAuthEnabled />);

    expect(screen.getByText('GitHub')).toBeInTheDocument();
  });

  it('submits form with email and password', async () => {
    mocks.signInEmail.mockResolvedValue({ error: null });
    mocks.readLoginSession.mockResolvedValue({ role: 'user', hasAdminAccess: false });

    render(<LoginForm />);

    fillAndSubmitCredentials();

    await waitFor(() => {
      expect(mocks.signInEmail).toHaveBeenCalledWith({
        email: 'test@example.com',
        password: 'password123',
      });
    });

    await waitFor(() => expect(mocks.locationAssign).toHaveBeenCalledWith('/en/member'));
  });

  it('redirects admins to canonical route when access is granted', async () => {
    mocks.signInEmail.mockResolvedValue({ error: null });
    let release!: (result: { role: string; hasAdminAccess: boolean }) => void;
    mocks.readLoginSession.mockReturnValueOnce(
      new Promise(resolve => {
        release = resolve;
      })
    );

    render(<LoginForm />);

    fillAndSubmitCredentials();

    await waitFor(() => expect(mocks.readLoginSession).toHaveBeenCalledOnce());
    expect(mocks.locationAssign).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Loading...' })).toBeDisabled();
    release({ role: 'admin', hasAdminAccess: true });
    await waitFor(() => expect(mocks.locationAssign).toHaveBeenCalledWith('/en/admin/overview'));
    expect(mocks.readLoginSession).toHaveBeenCalledOnce();
  });

  it('does not redirect admins without access', async () => {
    mocks.signInEmail.mockResolvedValue({ error: null });
    mocks.readLoginSession.mockResolvedValue({ role: 'admin', hasAdminAccess: false });

    render(<LoginForm />);

    fillAndSubmitCredentials();

    await waitFor(() => expect(mocks.locationAssign).not.toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('An error occurred')).toBeInTheDocument());
  });

  it('shows an error when canonical redirect is unavailable', async () => {
    mocks.signInEmail.mockResolvedValue({ error: null });
    mocks.readLoginSession.mockResolvedValue({ role: 'unknown', hasAdminAccess: false });

    render(<LoginForm />);

    fillAndSubmitCredentials();

    await waitFor(() => {
      expect(mocks.locationAssign).not.toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(screen.getByText(/unsupported account role/i)).toBeInTheDocument();
    });

    expect(mocks.emitAuthTelemetryEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: 'staff_post_login_redirect_failed',
        reason: 'unsupported_redirect_target',
        pathname: '/en/login',
      })
    );
  });

  it('emits telemetry when role sync never resolves after the retry window', async () => {
    mocks.signInEmail.mockResolvedValue({ error: null });
    mocks.readLoginSession.mockResolvedValue({ hasAdminAccess: false });

    render(<LoginForm />);

    fillAndSubmitCredentials();

    await waitFor(() => {
      expect(screen.getByText('An error occurred')).toBeInTheDocument();
    });

    expect(mocks.locationAssign).not.toHaveBeenCalled();
    expect(mocks.emitAuthTelemetryEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: 'staff_post_login_redirect_failed',
        reason: 'post_login_sync_timeout',
        pathname: '/en/login',
      })
    );
    expect(mocks.readLoginSession).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['invalid_credentials', 'Invalid credentials'],
    ['session_error', 'An error occurred'],
  ])('displays a fail-closed error for %s', async (kind, message) => {
    mocks.signInEmail.mockResolvedValue({
      error: kind === 'invalid_credentials' ? { message } : null,
    });
    if (kind === 'session_error')
      mocks.readLoginSession.mockRejectedValueOnce(new Error('Synthetic failure'));
    render(<LoginForm />);
    fillAndSubmitCredentials('test@example.com', 'wrongpassword');
    await waitFor(() => expect(screen.getByText(message)).toBeInTheDocument());
    expect(mocks.locationAssign).not.toHaveBeenCalled();
  });

  it('keeps loading feedback and credentials disabled through the verified document handoff', async () => {
    mocks.signInEmail.mockImplementation(
      () => new Promise(resolve => setTimeout(() => resolve({ error: null }), 100))
    );
    mocks.readLoginSession.mockResolvedValue({ role: 'user', hasAdminAccess: false });

    render(<LoginForm />);

    fillAndSubmitCredentials();

    await waitFor(() => expect(screen.getByText('Loading...')).toBeInTheDocument());

    await waitFor(() => expect(mocks.locationAssign).toHaveBeenCalledWith('/en/member'));
    expect(screen.getByRole('button', { name: 'Loading...' })).toBeDisabled();
    expect(screen.getByLabelText('Email')).toBeDisabled();
    expect(screen.getByLabelText('Password')).toBeDisabled();
    fireEvent.submit(screen.getByTestId('login-form'));
    expect(mocks.signInEmail).toHaveBeenCalledOnce();
    expect(mocks.readLoginSession).toHaveBeenCalledOnce();
    expect(mocks.locationAssign).toHaveBeenCalledOnce();
  });

  it('uses resolved onboarding for GitHub OAuth with server tenant context', async () => {
    const originalLocation = globalThis.location;
    setLoginFormLocation({ origin: 'http://localhost:3000' });

    render(<LoginForm githubOAuthEnabled tenantId="tenant_ks" />);
    const githubButton = screen.getByText('GitHub');
    fireEvent.click(githubButton);

    await waitFor(() => {
      expect(mocks.signInSocial).toHaveBeenCalledWith({
        provider: 'github',
        callbackURL: 'http://localhost:3000/en/login',
        additionalData: { onboarding: { tenant: 'tenant_ks', mode: 'resolved' } },
      });
    });

    setLoginFormLocation(originalLocation);
  });

  it('preserves the GitHub callback and defers a neutral tenant hint', async () => {
    const originalLocation = globalThis.location;
    mocks.searchParams = new URLSearchParams('tenantId=tenant_ks&next=%2Fen%2Fmember%2Fclaims');
    setLoginFormLocation({
      origin: 'http://localhost:3000',
      href: 'http://localhost:3000/en/login?tenantId=tenant_ks&next=%2Fen%2Fmember%2Fclaims',
    });

    render(<LoginForm githubOAuthEnabled />);

    fireEvent.click(screen.getByText('GitHub'));

    await waitFor(() => {
      expect(mocks.signInSocial).toHaveBeenCalledWith({
        provider: 'github',
        callbackURL:
          'http://localhost:3000/en/login?tenantId=tenant_ks&next=%2Fen%2Fmember%2Fclaims',
        additionalData: { onboarding: { tenant: 'tenant_ks', mode: 'deferred' } },
      });
    });

    setLoginFormLocation(originalLocation);
  });

  it('has forgot password link', () => {
    render(<LoginForm />);

    const forgotLink = screen.getByText('Forgot password?');
    expect(forgotLink.closest('a')).toHaveAttribute('href', '/forgot-password');
  });

  it('reveals and masks in place by keyboard without submitting or losing the password', async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    const password = screen.getByLabelText('Password');
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(password.parentElement).toBe(toggle.parentElement);
    expect(toggle).toHaveClass('size-[44px]');
    expect(toggle).toHaveAttribute('type', 'button');
    expect(password).toHaveAttribute('type', 'password');
    await user.type(password, 'example');
    await user.tab();
    expect(toggle).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAccessibleName('Hide password');
    expect(password).toHaveAttribute('type', 'text');
    await user.keyboard(' ');
    expect(toggle).toHaveAccessibleName('Show password');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveValue('example');
    expect(mocks.signInEmail).not.toHaveBeenCalled();
    await user.tab();
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveFocus();
  });

  it('has register link', () => {
    render(<LoginForm />);

    const registerLink = screen.getByText('Register');
    expect(registerLink.closest('a')).toHaveAttribute('href', '/pricing');
  });

  it('offers no price page while new sales are closed', () => {
    mocks.searchParams = new URLSearchParams('plan=standard');
    render(<LoginForm salesOpen={false} />);

    expect(screen.queryByText('Register')).toBeNull();
    expect(screen.getByText('Not open yet')).toBeInTheDocument();
    expect(screen.getByText('What it offers').closest('a')).toHaveAttribute('href', '/#membership');
    for (const link of screen.getAllByRole('link')) {
      expect(link.getAttribute('href')).not.toContain('/pricing');
    }
  });

  it('preserves selected plan in register link continuity', () => {
    mocks.searchParams = new URLSearchParams('tenantId=tenant_ks&plan=standard');
    render(<LoginForm />);

    const registerLink = screen.getByText('Register');
    expect(registerLink.closest('a')).toHaveAttribute('href', '/pricing?plan=standard');
  });

  it('redirects members to selected plan flow after login when plan query is present', async () => {
    mocks.searchParams = new URLSearchParams('plan=standard');
    mocks.signInEmail.mockResolvedValue({ error: null });
    mocks.readLoginSession.mockResolvedValue({ role: 'user', hasAdminAccess: false });

    render(<LoginForm />);

    fillAndSubmitCredentials();

    await waitFor(() => {
      expect(mocks.locationAssign).toHaveBeenCalledWith('/en/pricing?plan=standard');
    });
  });

  it('redirects to a safe next path after login when it matches the authenticated surface', async () => {
    mocks.searchParams = new URLSearchParams('next=%2Fen%2Fmember%2Fclaims');
    mocks.signInEmail.mockResolvedValue({ error: null });
    mocks.readLoginSession.mockResolvedValue({ role: 'user', hasAdminAccess: false });

    render(<LoginForm />);

    fillAndSubmitCredentials();

    await waitFor(() => expect(mocks.locationAssign).toHaveBeenCalledWith('/en/member/claims'));
  });

  it('falls back to the canonical route when next targets a different protected surface', async () => {
    mocks.searchParams = new URLSearchParams('next=%2Fen%2Fadmin%2Foverview');
    mocks.signInEmail.mockResolvedValue({ error: null });
    mocks.readLoginSession.mockResolvedValue({ role: 'user', hasAdminAccess: false });

    render(<LoginForm />);

    fillAndSubmitCredentials();

    await waitFor(() => expect(mocks.locationAssign).toHaveBeenCalledWith('/en/member'));
  });
});
