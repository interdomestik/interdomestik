import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SponsorOutlook } from '../../sponsor-coverage/outlook';
import { readPastDueMailContext, sponsorAccessContinues } from './dunning-sponsor';

const h = vi.hoisted(() => ({ locale: vi.fn(), outlook: vi.fn() }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, action: (tx: object) => unknown) =>
    action({ select: () => ({ from: () => ({ where: h.locale }) }) }),
}));
vi.mock('../../sponsor-coverage/outlook', () => ({ readSponsorOutlook: h.outlook }));

const periodEnd = new Date('2027-01-01T00:00:00Z');
const outlook = (covering: boolean, nextStart: string | null): SponsorOutlook => ({
  covering: covering ? ({} as SponsorOutlook['covering']) : null,
  nextStart: nextStart ? new Date(nextStart) : null,
});

describe('sponsorAccessContinues', () => {
  it.each([
    ['no sponsor outlook', undefined, periodEnd, false],
    ['covered now', outlook(true, null), periodEnd, true],
    ['coverage starts by the period end', outlook(false, '2027-01-01T00:00:00Z'), periodEnd, true],
    [
      'coverage starts after the period end',
      outlook(false, '2027-01-02T00:00:00Z'),
      periodEnd,
      false,
    ],
    [
      'future coverage without a known period end',
      outlook(false, '2026-12-01T00:00:00Z'),
      null,
      false,
    ],
  ] as const)('%s', (_name, value, end, expected) => {
    expect(sponsorAccessContinues(value, end)).toBe(expected);
  });
});

describe('readPastDueMailContext', () => {
  const args = {
    authority: mintTestTenantAuthority('tenant_mk'),
    userId: 'member',
    sub: { id: 'sub' } as Parameters<typeof readPastDueMailContext>[0]['sub'],
    now: periodEnd,
  };

  beforeEach(() => {
    h.outlook.mockResolvedValue(new Map());
    h.locale.mockResolvedValue([{ locale: 'sr' }]);
  });

  it("answers the member's stored language, or the tenant's when none is stored", async () => {
    await expect(readPastDueMailContext(args)).resolves.toEqual({
      accessContinues: false,
      locale: 'sr',
    });
    h.locale.mockResolvedValue([]);
    await expect(readPastDueMailContext(args)).resolves.toMatchObject({ locale: 'mk' });
  });

  it('lets the event go on in the tenant language and reports the cause when the language read fails', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    h.locale.mockRejectedValue(new Error('connection terminated'));
    await expect(readPastDueMailContext(args)).resolves.toEqual({
      accessContinues: false,
      locale: 'mk',
    });
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('language not read'),
      expect.any(Error)
    );
    report.mockRestore();
  });

  it('does not read the language after a failed cover read', async () => {
    h.locale.mockClear();
    h.outlook.mockRejectedValue(new Error('connection terminated'));
    await expect(readPastDueMailContext(args)).rejects.toThrow('connection terminated');
    expect(h.locale).not.toHaveBeenCalled();
  });
});
