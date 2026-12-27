import { vi } from 'vitest';

type Listener = (event: { event_id: string }, answer: { statusCode?: number }) => void;

const listeners = new Set<Listener>();
const queued: string[] = [];
let events = 0;

/** What the alert service answers to the queued events; a rejection stands for a process that stops. */
export const answerAlert = vi.fn<() => Promise<number | undefined>>(() => Promise.resolve(200));

/** The part of the SDK that the triggers use. An event leaves the process only in `flush`. */
export const sentry = {
  captureException: vi.fn(),
  captureMessage: vi.fn<(message: string, context: unknown) => string>(() => {
    events += 1;
    queued.push(`event-${events}`);
    return `event-${events}`;
  }),
  getClient: () => ({
    on: (_hook: string, listener: Listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  }),
  flush: async () => {
    const sent = queued.splice(0);
    const statusCode = await answerAlert();
    for (const listener of listeners) {
      for (const id of sent) listener({ event_id: id }, { statusCode });
    }
    return true;
  },
};
