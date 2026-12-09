import { vi } from 'vitest';
import './page-vehicle-mocks.setup';

vi.mock('@/features/office-agent-contact/read.server', () => import('./page-contact-mock'));
vi.mock(
  '@/features/office-agent-contact/office-contact-panel',
  () => import('./page-contact-mock')
);
