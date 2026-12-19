import type { ReactNode } from 'react';
import type { ClaimOpsDetail } from '../../types';

/** Shared by the ClaimHeader tests: a minimal admin claim and the module mocks it renders with. */
export const headerClaim = {
  id: 'claim-1',
  claimNumber: 'CLM-KS-2026-000002',
  code: 'CLM-2',
  memberNumber: 'MEM-2026-000002',
  memberId: 'member-1',
  memberName: 'Member',
  lifecycleStage: 'intake',
  title: 'Vehicle: Parking damage',
  category: 'vehicle',
  createdAt: new Date('2026-11-12T10:00:00Z'),
} as unknown as ClaimOpsDetail;

export const headerTranslationsMock = () => ({
  useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
});

export const headerNavigationMock = (search: () => string = () => '') => ({
  usePathname: () => '/sq/admin/claims/claim-1',
  useSearchParams: () => new URLSearchParams(search()),
});

export const headerRoutingMock = () => ({
  Link: ({ children, href, ...props }: Readonly<{ children: ReactNode; href: string }>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
});
