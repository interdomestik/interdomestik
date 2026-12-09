import { vi } from 'vitest';

vi.mock('./vehicle-evidence-read', () => import('./page-vehicle-evidence-mock'));
vi.mock('@/actions/staff-claims/transition-evidence', () => import('./page-vehicle-evidence-mock'));
