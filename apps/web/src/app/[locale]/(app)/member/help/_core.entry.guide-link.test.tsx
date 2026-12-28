import { installCoreHooks } from './_core.entry.hooks.test-support';
import { mocks, renderPage } from './_core.entry.test-support';
import { screen, within } from '@testing-library/react';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { getTranslations } from 'next-intl/server';

import { describe, expect, it } from 'vitest';

describe('member help incident guide link', () => {
  installCoreHooks();

  it('links the help resources to the member incident guide without forwarding context', async () => {
    await renderPage({ claimId: 'claim-1', source: 'member_claim_detail', support: 'created' });

    const guideLink = screen.getByTestId('member-help-incident-guide-link').closest('a')!;
    expect(guideLink).toHaveAttribute('href', '/member/incident-guide');
    expect(guideLink).toHaveTextContent('qa.incident_guide');
    expect(guideLink.getAttribute('href')).not.toContain('?');
    expect(guideLink.getAttribute('href')).not.toContain('claim-1');
    expect(getTranslations).toHaveBeenCalledWith({
      locale: 'en',
      namespace: 'dashboard.member.home',
    });

    expect(screen.getByTestId('member-help-guides')).toContainElement(guideLink);
    expect(
      within(screen.getByTestId('member-support-handoff-card')).queryByTestId(
        'member-help-incident-guide-link'
      )
    ).not.toBeInTheDocument();
    expect(screen.getAllByTestId('member-help-incident-guide-link')).toHaveLength(1);
  });

  it('links the help resources directly to the abroad area without forwarding context', async () => {
    await renderPage({
      claimId: 'claim-1',
      country: 'IT',
      source: 'member_claim_detail',
      support: 'created',
    });

    const abroadLink = screen.getByTestId('member-help-abroad-link').closest('a')!;
    expect(abroadLink).toHaveAttribute('href', '/member/diaspora');
    expect(abroadLink).toHaveTextContent('qa.abroad');
    expect(abroadLink.getAttribute('href')).not.toContain('?');
    expect(abroadLink.getAttribute('href')).not.toContain('claim-1');
    expect(abroadLink.getAttribute('href')).not.toContain('IT');
    expect(screen.queryByRole('link', { name: /qa\.abroad/ })).toBe(abroadLink);
    expect(screen.queryByRole('link', { name: /green-card/ })).not.toBeInTheDocument();
    expect(document.querySelector('a[href*="/member/green-card"]')).toBeNull();

    expect(screen.getByTestId('member-help-guides')).toContainElement(abroadLink);
    expect(abroadLink).not.toHaveTextContent('qa.incident_guide');
    expect(
      within(screen.getByTestId('member-support-handoff-card')).queryByTestId(
        'member-help-abroad-link'
      )
    ).not.toBeInTheDocument();
    expect(screen.getAllByTestId('member-help-abroad-link')).toHaveLength(1);
  });

  it('keeps the existing help links intact next to the guide link', async () => {
    mocks.admit.mockResolvedValueOnce({
      ok: true,
      authorized: {
        authority: mintTestTenantAuthority('tenant_ks'),
        session: { user: { id: 'member-1', role: 'member', tenantId: 'tenant_ks' } },
      },
    });
    await renderPage();

    expect(screen.getByRole('link', { name: /legal\.consumerRights/ })).toHaveAttribute(
      'href',
      '/member/rights'
    );
    expect(screen.getByRole('link', { name: /help\.call/ })).toHaveAttribute(
      'href',
      'tel:+38349900600'
    );
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute(
      'href',
      'https://wa.me/38349900600'
    );
    expect(screen.getByTestId('member-page-ready')).toBeVisible();
  });

  it('shows no guide link when the member has not passed acceptance', async () => {
    mocks.admit.mockResolvedValueOnce({ ok: false, failure: { code: 'acceptance_required' } });
    await renderPage();

    expect(screen.getByTestId('acceptance-step-ready')).toBeVisible();
    expect(screen.queryByTestId('member-help-incident-guide-link')).not.toBeInTheDocument();
    expect(screen.queryByTestId('member-help-abroad-link')).not.toBeInTheDocument();
  });

  it('redirects non-member roles before any guide link renders', async () => {
    mocks.admit.mockResolvedValueOnce({
      ok: true,
      authorized: {
        authority: {},
        session: { user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' } },
      },
    });

    await expect(renderPage()).rejects.toThrow(/^redirect:/);
    expect(screen.queryByTestId('member-help-incident-guide-link')).not.toBeInTheDocument();
    expect(screen.queryByTestId('member-help-abroad-link')).not.toBeInTheDocument();
  });
});
