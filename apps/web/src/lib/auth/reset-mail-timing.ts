import { AsyncLocalStorage } from 'node:async_hooks';

const answerFirst = new AsyncLocalStorage<true>();

/**
 * For the public reset request only: the reset mail this work asks for is sent after the answer, so
 * the answer for a known address does not wait for the mail provider. Every other caller of the
 * reset (activation, office and agent invites, the mail outbox) records a result and must not use
 * it: without it the caller waits until the transport has answered.
 */
export function withResetMailAfterAnswer<T>(work: () => T): T {
  return answerFirst.run(true, work);
}

export function resetMailWaitsForAnswer(): boolean {
  return answerFirst.getStore() === true;
}
