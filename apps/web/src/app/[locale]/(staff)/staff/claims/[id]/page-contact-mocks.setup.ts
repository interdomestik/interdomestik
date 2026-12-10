import { vi } from 'vitest';

vi.mock('@/components/crm/office-member-history', () => ({
  OfficeMemberHistory: ({ member }: { member: { id: string } }) =>
    `office-member-history:${member.id}`,
}));

vi.mock('@/features/office-agent-contact/read.server', () => import('./page-contact-mock'));
vi.mock(
  '@/features/office-agent-contact/office-contact-panel',
  () => import('./page-contact-mock')
);
