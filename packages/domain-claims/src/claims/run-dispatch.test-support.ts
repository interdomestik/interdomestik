import { beforeEach, vi, type Mock } from 'vitest';
import {
  deliveryFailure,
  type AttemptResult,
} from '@interdomestik/domain-communications/notification-deliveries/worker';
import { delivery, harness } from './run.test-support';

const mocks: { withAuthority: Mock; prepare: Mock } = vi.hoisted(() => ({
  withAuthority: vi.fn(),
  prepare: vi.fn(),
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withAuthority,
}));
vi.mock('./prepare-notification-delivery', () => ({ prepareNotificationDelivery: mocks.prepare }));

const setup = (...rows: ReturnType<typeof delivery>[]) =>
  harness(mocks.withAuthority, mocks.prepare, rows);
type Failure = Extract<AttemptResult, { ok: false }>;
const refused: Failure = deliveryFailure('smtp_pre_acceptance', true);
const ambiguous: Failure = deliveryFailure('timeout', true);

beforeEach(() => vi.resetAllMocks());

export { ambiguous, mocks, refused, setup };

export const resendRefused = { ...refused, code: 'resend_pre_acceptance' } as const;
