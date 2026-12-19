import { fireEvent, screen, within } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { wireResponse, wireRow } from '@/test/fixtures/claims-list-wire';
import claims from '@/messages/en/claims.json';
import common from '@/messages/en/common.json';
import {
  catalogues,
  deferFetch,
  mockFetch,
  navigation,
  setupApiTable,
} from './member-claims-table-test-support';

vi.unmock('next-intl');
const loadMocks = vi.hoisted(() => () => import('./member-claims-table-test-support'));
vi.mock('next/navigation', async () => (await loadMocks()).nextNavigationMock());
vi.mock('@/i18n/routing', async () => (await loadMocks()).routingMock());
vi.mock('./claim-status-badge', async () => (await loadMocks()).claimStatusBadgeMock());

function pageOneGuidance(locale: keyof typeof catalogues, filtered: boolean) {
  const t = createTranslator({ locale, messages: catalogues[locale], namespace: 'claims' });
  return t('memberList.pageEmptyReturn', { filtered: filtered ? 'yes' : 'no', page: '1' });
}

const renderTable = await setupApiTable();
describe('MemberClaimsTable empty later page recovery', () => {
  it.each(['en', 'sq'] as const)(
    'tells a filtered stale page in %s that Previous opens page one with the same filters',
    async locale => {
      navigation.query = 'page=3&status=submitted&search=late';
      mockFetch({ ...wireResponse([]), page: 3, totalPages: 1 });
      renderTable(locale);

      const messages = catalogues[locale];
      const guidance = pageOneGuidance(locale, true);
      const empty = await screen.findByTestId('member-claims-empty');
      expect(within(empty).getByText(guidance)).toBeVisible();
      expect(within(empty).queryByRole('status')).not.toBeInTheDocument();

      const previous = within(empty).getByRole('link', { name: messages.common.previous });
      expect(previous).toHaveAttribute('href', '/member/claims?status=submitted&search=late');
      expect(previous).toHaveAccessibleDescription(guidance);
      expect(within(empty).getAllByRole('link')).toHaveLength(1);
    }
  );

  it('omits the filter wording when the stale page has no filters', async () => {
    navigation.query = 'page=4';
    mockFetch({ ...wireResponse([]), page: 4, totalPages: 1 });
    renderTable();

    const empty = await screen.findByTestId('member-claims-empty');
    const previous = within(empty).getByRole('link', { name: common.common.previous });
    expect(previous).toHaveAttribute('href', '/member/claims');
    expect(previous).toHaveAccessibleDescription(pageOneGuidance('en', false));
    expect(empty).not.toHaveTextContent(pageOneGuidance('en', true));
  });

  it('keeps the guidance off the normal empty state and normal pagination', async () => {
    navigation.query = 'search=none';
    mockFetch(wireResponse([]));
    const { commit } = renderTable();

    const empty = await screen.findByTestId('member-claims-empty');
    expect(empty).toHaveTextContent(claims.claims.empty.filtered);
    expect(empty).not.toHaveTextContent(pageOneGuidance('en', true));
    expect(within(empty).queryByRole('link')).not.toBeInTheDocument();

    mockFetch({ ...wireResponse([wireRow()]), page: 3, totalPages: 4 });
    commit('page=3');
    expect(await screen.findByRole('link', { name: 'Flight Delay' })).toBeVisible();
    const previous = screen.getByTestId('member-claims-page-previous');
    expect(previous).toHaveAttribute('href', '/member/claims?page=2');
    expect(previous).not.toHaveAccessibleDescription();
    expect(screen.queryByText(pageOneGuidance('en', false))).not.toBeInTheDocument();
  });

  it('drops the guidance and its description while the page-one request is pending', async () => {
    navigation.query = 'page=3&search=late';
    mockFetch({ ...wireResponse([]), page: 3, totalPages: 1 });
    const { commit } = renderTable();

    const previous = await screen.findByRole('link', { name: common.common.previous });
    const finish = deferFetch();
    previous.focus();
    fireEvent.click(previous);
    expect(navigation.push).toHaveBeenCalledWith('/member/claims?search=late', { scroll: false });

    commit('search=late');
    expect(previous).toHaveFocus();
    expect(previous).toHaveAccessibleName(common.common.previous);
    expect(previous).not.toHaveAccessibleDescription();
    expect(screen.queryByText(pageOneGuidance('en', true))).not.toBeInTheDocument();

    finish(new Response(JSON.stringify(wireResponse([wireRow()]))));
    expect(await screen.findByRole('link', { name: 'Flight Delay' })).toBeVisible();
  });
});
