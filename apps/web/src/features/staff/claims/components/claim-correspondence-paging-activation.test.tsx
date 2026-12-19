import catalog from '@/messages/en/staff-correspondence.json';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { ClaimCorrespondenceList } from './ClaimCorrespondenceList';
import { claimId, outbound } from './claim-case-register.test-fixture';
import { copy } from './claim-correspondence-paging.test-support';

vi.unmock('next-intl');
vi.mock('next/navigation', async () =>
  (await import('./claim-correspondence-paging.test-support')).navigationModule()
);
vi.mock('@/actions/staff-claims/correspondence', async () =>
  (await import('./claim-correspondence-paging.test-support')).correspondenceActionsModule()
);
vi.mock('@/i18n/routing', async () =>
  (await import('./claim-correspondence-paging.test-support')).routingModule()
);

// Only a plain click or Enter that navigates this tab is a paging activation; modified clicks open
// elsewhere and browser history moves (popstate) drop any pending activation.
describe('paging focus recovery ignores activations that do not page this tab', () => {
  describe.each([
    ['staff', undefined],
    ['admin', { staffSearch: 'Alex A' }],
  ] as const)('%s register', (_route, adminQuery) => {
    function twoPages(page: number) {
      return (
        <NextIntlClientProvider locale="en" messages={catalog}>
          <ClaimCorrespondenceList
            claimId={claimId}
            canWrite={false}
            entries={[outbound]}
            documents={[]}
            page={page}
            perPage={20}
            total={21}
            adminQuery={adminQuery}
          />
        </NextIntlClientProvider>
      );
    }

    it.each([
      ['Ctrl', { ctrlKey: true }],
      ['Cmd', { metaKey: true }],
      ['Shift', { shiftKey: true }],
      ['Alt', { altKey: true }],
    ])(
      'leaves focus alone on Back after a %s-click opened Previous elsewhere',
      (_key, modifier) => {
        const view = render(twoPages(2));
        fireEvent.click(screen.getByRole('link', { name: copy.previous }), modifier);
        // The tab stays on page 2; browser Back then returns it to page 1.
        act(() => {
          globalThis.dispatchEvent(new PopStateEvent('popstate'));
        });
        view.rerender(twoPages(1));
        expect(document.body).toHaveFocus();
      }
    );

    it.each([
      ['Ctrl-click', { ctrlKey: true }],
      ['middle-button click', { button: 1 }],
    ])('records no activation for a %s even without a popstate', (_kind, init) => {
      const view = render(twoPages(2));
      fireEvent.click(screen.getByRole('link', { name: copy.previous }), init);
      view.rerender(twoPages(1));
      expect(document.body).toHaveFocus();
    });

    it('drops a pending activation when Back navigates before the paging link lands', () => {
      const view = render(twoPages(2));
      fireEvent.click(screen.getByRole('link', { name: copy.previous }));
      act(() => {
        globalThis.dispatchEvent(new PopStateEvent('popstate'));
      });
      view.rerender(twoPages(1));
      expect(document.body).toHaveFocus();
    });

    it('still recovers focus after a plain click on Previous', () => {
      const view = render(twoPages(2));
      const previous = screen.getByRole('link', { name: copy.previous });
      previous.focus();
      fireEvent.click(previous);
      view.rerender(twoPages(1));
      expect(screen.getByRole('link', { name: copy.next })).toHaveFocus();
    });
  });
});
