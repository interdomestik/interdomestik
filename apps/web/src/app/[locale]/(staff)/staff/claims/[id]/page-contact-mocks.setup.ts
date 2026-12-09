import { vi } from 'vitest';

vi.mock('@/features/office-agent-contact/read.server', () => import('./page-contact-mock'));
vi.mock(
  '@/features/office-agent-contact/office-contact-panel',
  () => import('./page-contact-mock')
);
