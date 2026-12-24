import { vi } from 'vitest';

const caseOpen = vi.hoisted(() => ({
  recordCaseOpened: vi.fn(() => Promise.resolve()),
  recordCaseOpenRefused: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/lib/case-open-record', () => caseOpen);

export { caseOpen };
