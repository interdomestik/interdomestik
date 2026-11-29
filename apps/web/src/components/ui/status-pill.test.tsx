import { claimStatusCases, expectStatusPill, statusTones } from '@/test/status-pill-cases';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { claimStatusTone, StatusPill } from './status-pill';

describe('claimStatusTone', () => {
  it.each(claimStatusCases)('maps %s to %s', (status, tone) => {
    expect(claimStatusTone(status)).toBe(tone);
  });

  it.each([null, undefined, '', 'unknown', 'constructor'])('maps %s to neutral', status => {
    expect(claimStatusTone(status)).toBe('neutral');
  });
});

describe('StatusPill', () => {
  it.each(statusTones)('renders the %s colors and icon', tone => {
    render(
      <StatusPill tone={tone} data-testid="pill">
        Status
      </StatusPill>
    );
    const pill = screen.getByTestId('pill');
    expect(pill).toHaveTextContent('Status');
    expectStatusPill(pill, tone);
  });
});
