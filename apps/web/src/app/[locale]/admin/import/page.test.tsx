import { describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ setRequestLocale: vi.fn() }));
vi.mock('next-intl/server', () => ({ setRequestLocale: hoisted.setRequestLocale }));
vi.mock('@/features/admin/member-import/components/MemberImportPage', () => ({
  MemberImportPage: () => null,
}));

import AdminMemberImportRoute from './page';

describe('AdminMemberImportRoute', () => {
  it('sets the locale and forwards nothing from the request but the locale', async () => {
    const view = await AdminMemberImportRoute({ params: Promise.resolve({ locale: 'sq' }) });
    expect(hoisted.setRequestLocale).toHaveBeenCalledWith('sq');
    expect(view.props).toEqual({ locale: 'sq' });
  });
});
