import { expect, it } from 'vitest';
import { buildStaffNavigation } from './staff-navigation';

const items = (role: string, memberImport?: boolean) =>
  buildStaffNavigation({ role, memberImport, tNav: key => key, tClaims: key => key });

it('links the member import last, only for staff and only where the screen exists', () => {
  expect(items('staff', true).at(-1)).toMatchObject({
    title: 'memberImport',
    href: '/staff/import',
  });
  for (const shown of [items('staff'), items('staff', false), items('branch_manager', true)])
    expect(shown.map(item => item.href)).not.toContain('/staff/import');
});

it('has a distinct icon for every destination', () => {
  const icons = items('staff', true).map(item => item.icon);
  expect(new Set(icons).size).toBe(icons.length);
});
