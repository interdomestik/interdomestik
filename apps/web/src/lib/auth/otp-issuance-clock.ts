import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';

export const SIGN_IN_CODE_TTL_MS = 300_000;

const issuanceStart = new AsyncLocalStorage<number>();

export function withOtpIssuanceStart<T>(startedAt: number, issue: () => T): T {
  return issuanceStart.run(startedAt, issue);
}

export function readOtpIssuanceStart(): number | undefined {
  return issuanceStart.getStore();
}
