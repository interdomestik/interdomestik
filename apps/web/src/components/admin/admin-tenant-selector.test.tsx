import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminTenantSelector } from './admin-tenant-selector';

const state = vi.hoisted(() => ({ query: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(state.query) }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/routing', () => ({
  usePathname: () => '/admin/users',
  useRouter: () => ({ replace: state.replace }),
}));

const tenants = [
  { id: 'tenant_mk', name: 'Interdomestik', countryCode: 'MK' },
  { id: 'tenant_ks', name: 'Interdomestik', countryCode: 'XK' },
];

beforeEach(() => {
  state.query = '';
  state.replace.mockClear();
  // jsdom has no layout; the opened list scrolls its chosen option into view.
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

describe('the chosen tenant in the bar', () => {
  it('names the tenant the page shows, with its country', () => {
    state.query = 'tenantId=tenant_ks';
    render(<AdminTenantSelector tenants={tenants} defaultTenantId="tenant_mk" />);
    const choice = screen.getByRole('combobox', { name: 'placeholder: Interdomestik (KS)' });
    expect(choice).toHaveTextContent('Interdomestik (KS)');
  });

  it('keeps the page and its query when another tenant is chosen', async () => {
    state.query = 'role=agent';
    const user = userEvent.setup();
    render(<AdminTenantSelector tenants={tenants} defaultTenantId="tenant_mk" />);
    const choice = screen.getByRole('combobox', { name: 'placeholder: Interdomestik (MK)' });
    choice.focus();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('option', { name: 'Interdomestik (KS)' }));
    expect(state.replace).toHaveBeenCalledExactlyOnceWith(
      '/admin/users?role=agent&tenantId=tenant_ks'
    );
  });

  it('shows nothing without tenants to choose from', () => {
    const { container } = render(<AdminTenantSelector tenants={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
