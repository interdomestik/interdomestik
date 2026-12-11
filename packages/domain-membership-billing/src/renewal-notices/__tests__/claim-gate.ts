import { deferred } from './renewal-notices.test-support';

type WorkerModule = typeof import('../../expiry-deliveries');

const claimGate = { wait: null as Promise<void> | null };

/**
 * Run B takes its due list, then waits before its first claim, so it reaches the notice only
 * after run A has acted on it. Returns the gate that lets B continue.
 */
export function gateFirstClaim() {
  const gate = deferred();
  claimGate.wait = gate.promise;
  return gate;
}

export function clearClaimGate() {
  claimGate.wait = null;
}

/** The expiry worker module with its first `claim` call held until the gate opens. */
export function gatedWorkerModule(original: WorkerModule): WorkerModule {
  return {
    ...original,
    createExpiryDeliveryWorker: options => {
      const worker = original.createExpiryDeliveryWorker(options);
      return {
        ...worker,
        claim: async (...args: Parameters<typeof worker.claim>) => {
          const wait = claimGate.wait;
          claimGate.wait = null;
          if (wait) await wait;
          return worker.claim(...args);
        },
      };
    },
  };
}
