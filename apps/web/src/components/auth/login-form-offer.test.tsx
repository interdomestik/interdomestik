import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { loginFormMocks as mocks, resetLoginFormHarness } from '@/test/login-form-harness';
import { LoginForm } from './login-form';

describe('LoginForm and the public offer', () => {
  beforeEach(resetLoginFormHarness);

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
});
