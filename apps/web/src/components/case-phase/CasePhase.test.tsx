import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';

import mkMessages from '@/messages/mk/claims.json';
import messages from '@/messages/sq/claims.json';

import { CasePhase } from './CasePhase';
import {
  CASE_PHASES,
  casePhaseFromStatus,
  occurredCasePhases,
  type CasePhaseTurn,
} from './case-phase';

vi.unmock('next-intl');

describe('case phase from the current status', () => {
  it.each([
    ['submitted', 'sent', 1],
    ['submitted_to_airline', 'sent', 1],
    ['verification', 'check', 2],
    ['evaluation', 'assessment', 3],
    ['negotiation', 'talks', 4],
    ['court', 'court', 4],
    ['resolved', 'resolved', 5],
    ['rejected', 'rejected', 5],
    ['draft', 'draft', null],
  ] as const)('maps %s to %s', (status, name, step) => {
    const phase = casePhaseFromStatus(status);
    expect(phase).toBe(name);
    expect(phase && CASE_PHASES[phase].step).toBe(step);
  });

  it.each(['unknown', 'constructor', '', null])('gives %s no phase', status => {
    expect(casePhaseFromStatus(status)).toBeNull();
  });
});

function show(
  status: string,
  turn: CasePhaseTurn,
  size: Parameters<typeof CasePhase>[0]['size'],
  history?: Parameters<typeof occurredCasePhases>[0]
) {
  return render(
    <NextIntlClientProvider locale="sq" messages={messages} timeZone="Europe/Skopje">
      <CasePhase
        phase={casePhaseFromStatus(status)}
        turn={turn}
        size={size}
        occurred={history && occurredCasePhases(history)}
        showNoAction
      />
    </NextIntlClientProvider>
  );
}

describe('case phase presentation', () => {
  it.each(['large', 'memberDetail'] as const)(
    'provides the phase disclosure for %s detail',
    size => {
      render(
        <NextIntlClientProvider locale="mk" messages={mkMessages} timeZone="Europe/Skopje">
          <CasePhase
            phase="check"
            size={size}
            turn={null}
            officePosition={
              size === 'large' ? (step, total) => `Фаза ${step} од ${total}` : undefined
            }
          />
        </NextIntlClientProvider>
      );
      const disclosure =
        screen.getByTestId('case-phase-large').querySelector('details') ??
        screen.getByTestId('case-phase-large');
      expect(disclosure).not.toHaveAttribute('open');
      const summary = disclosure.querySelector('summary');
      expect(summary).toHaveTextContent(/Фаза 2 од 5/);
      expect(summary?.querySelector('strong')).toHaveTextContent(/^Проверка$/);
      const list = disclosure.querySelector('ol');
      expect(list?.children).toHaveLength(5);
      expect(list?.children[1]).toHaveTextContent(/^Проверка$/);
    }
  );

  it('uses ticks for past marks on the member detail when no history distinguishes them', () => {
    show('resolved', null, 'memberDetail');
    const marks = screen.getByTestId('case-phase-large').querySelectorAll('[data-phase-step]');
    expect(marks).toHaveLength(5);
    for (const mark of Array.from(marks).slice(0, 4)) {
      expect(mark).toHaveAttribute('data-mark', 'done');
      expect(mark.querySelector('.lucide-check')).toBeInTheDocument();
    }
    expect(marks[4]).toHaveAttribute('aria-current', 'step');
  });

  it('keeps skipped steps distinct from completed steps on the member detail', () => {
    show('resolved', null, 'memberDetail', [{ statusFrom: 'evaluation', statusTo: 'resolved' }]);
    const marks = screen.getByTestId('case-phase-large').querySelectorAll('[data-phase-step]');
    expect(marks[2].querySelector('.lucide-check')).toBeInTheDocument();
    expect(marks[3]).toHaveAttribute('data-mark', 'later');
    expect(marks[3].querySelector('.lucide-check')).not.toBeInTheDocument();
  });

  it('shows one current step and names completed steps in the large size', () => {
    show('verification', 'you', 'large', [{ statusFrom: 'submitted', statusTo: 'verification' }]);
    const list = screen.getByRole('list', { name: 'Faza e rastit' });
    expect(list.tagName).toBe('OL');
    expect(list).not.toHaveAttribute('role');
    const steps = within(list).getAllByRole('listitem');
    expect(steps).toHaveLength(5);
    expect(steps[0]).toHaveTextContent('Dorëzuar, Përfunduar');
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect(steps[1]).toHaveTextContent('Kontroll');
    expect(list.querySelectorAll('[aria-current]')).toHaveLength(1);
    expect(screen.getByText('Radha juaj')).toBeVisible();
    expect(screen.queryByText(/asgjë për të bërë/)).toBeNull();
  });

  it.each(['verification', 'negotiation'])('marks talks on refusal only after %s', statusFrom => {
    show('rejected', null, 'large', [{ statusFrom, statusTo: 'rejected' }]);
    const talks = screen.getAllByRole('listitem')[3];
    expect(talks.querySelector('svg.lucide-check') !== null).toBe(statusFrom === 'negotiation');
    expect(talks.textContent?.includes('Përfunduar')).toBe(statusFrom === 'negotiation');
  });

  it('checks only verification when court followed it directly', () => {
    show('court', 'office', 'large', [{ statusFrom: 'verification', statusTo: 'court' }]);
    const steps = screen.getAllByRole('listitem');
    expect(steps[0]).toHaveAttribute('data-mark', 'later');
    expect(steps[0].querySelector('.lucide-send')).toBeInTheDocument();
    expect(steps[1]).toHaveAttribute('data-mark', 'done');
    expect(steps[1].querySelector('.lucide-check')).toBeInTheDocument();
    expect(steps[1]).toHaveTextContent('Kontroll, Përfunduar');
    expect(steps[2]).toHaveAttribute('data-mark', 'later');
    expect(screen.getAllByText(/Përfunduar/)).toHaveLength(1);
    expect(steps[3].querySelector('svg.lucide-gavel')).toBeInTheDocument();
  });

  it.each([
    { view: 'home', history: undefined },
    { view: 'case detail with empty history', history: [] },
    {
      view: 'case detail with fallback history',
      history: [{ statusFrom: null, statusTo: 'evaluation' }],
    },
  ])('shows blue marks with their own icons and no completion claim on $view', ({ history }) => {
    const { container } = show('evaluation', 'you', 'large', history);
    expect(container.querySelectorAll('[data-mark="done"]')).toHaveLength(2);
    expect(container.querySelector('[data-mark="done"] .lucide-send')).toBeInTheDocument();
    expect(container.querySelector('[data-mark="done"] .lucide-search')).toBeInTheDocument();
    expect(container.querySelector('.lucide-check')).not.toBeInTheDocument();
    expect(screen.queryByText(/Përfunduar/)).not.toBeInTheDocument();
  });

  it('shows the office turn and the no-action copy', () => {
    show('evaluation', 'office', 'large');
    expect(screen.getByText('Punon zyra')).toBeVisible();
    expect(screen.getByText("Ju tani s'keni asgjë për të bërë")).toBeVisible();
  });

  it.each(['large', 'small'] as const)('uses Gjyq at step four in the %s size', size => {
    show('court', 'office', size);
    expect(screen.getByText('Gjyq')).toBeVisible();
    expect(screen.queryByText('Bisedime')).toBeNull();
    const phase = screen.getByTestId(`case-phase-${size}`);
    expect(phase.querySelectorAll('[data-mark="done"]')).toHaveLength(3);
  });

  it('announces one compact position with five decorative bars', () => {
    show('verification', 'you', 'small');
    const phase = screen.getByTestId('case-phase-small');
    expect(phase.querySelectorAll('[data-mark]')).toHaveLength(5);
    expect(screen.getAllByText('Kontroll, 2 nga 5')).toHaveLength(1);
    expect(screen.getByText('Kontroll')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Radha juaj')).toBeVisible();
    expect(screen.queryByText('Përfunduar')).toBeNull();
  });

  it('uses the court icon and label in the office list', () => {
    show('court', null, 'officeList');
    const phase = screen.getByTestId('case-phase-small');
    expect(phase).toHaveAttribute('data-office-list-phase');
    expect(within(phase).getByText('Gjyq').querySelector('svg.lucide-gavel')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    expect(within(phase).getByText('Gjyq, 4 nga 5')).not.toHaveAttribute('aria-hidden');
  });

  it.each([
    ['resolved', 'Zgjidhur', 'lucide-check'],
    ['rejected', 'Refuzuar', 'lucide-x'],
  ] as const)('shows the %s outcome in both sizes', (status, label, icon) => {
    for (const size of ['small', 'large'] as const) {
      const view = show(status, 'you', size);
      const phase = screen.getByTestId(`case-phase-${size}`);
      expect(phase).toHaveAttribute('data-tone', status);
      expect(screen.getByText(label)).toBeVisible();
      const mark = size === 'large' ? phase.querySelector('[aria-current="step"]') : phase;
      expect(mark?.querySelector(`svg.${icon}`)).toBeInTheDocument();
      expect(phase.querySelectorAll('[data-mark="done"]')).toHaveLength(4);
      expect(screen.queryByText('Radha juaj')).toBeNull();
      view.unmount();
    }
  });

  it.each(['large', 'small'] as const)('shows only Skicë for a draft in the %s size', size => {
    const { container } = show('draft', 'you', size);
    expect(screen.getByText('Skicë')).toBeVisible();
    expect(container.querySelector('[data-mark]')).toBeNull();
  });

  it('shows nothing for an unknown status', () => {
    expect(show('unknown', 'office', 'large').container).toBeEmptyDOMElement();
  });

  it('keeps the phase without claiming a turn when the turn is unavailable', () => {
    show('verification', null, 'large');
    expect(screen.getByText('Kontroll')).toBeVisible();
    expect(screen.queryByText('Punon zyra')).toBeNull();
    expect(screen.queryByText('Radha juaj')).toBeNull();
  });
});
