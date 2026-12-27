import * as Sentry from '@sentry/nextjs';

const DELIVERY_LIMIT_MS = 3_000;

/**
 * Sends one alert and returns only when Sentry has accepted it; anything else is an error. `flush`
 * alone answers true for an event that was dropped or refused, so the answer to this event counts.
 */
export async function deliverAlert(
  message: string,
  context: Exclude<Parameters<typeof Sentry.captureMessage>[1], string | undefined>
): Promise<void> {
  const answers = new Map<string | undefined, number | undefined>();
  const stop = Sentry.getClient()?.on('afterSendEvent', (event, answer) => {
    answers.set(event.event_id, answer.statusCode);
  });
  try {
    const eventId = Sentry.captureMessage(message, context);
    await Sentry.flush(DELIVERY_LIMIT_MS);
    // The answer is passed on in the same turn in which the queue becomes empty.
    await new Promise(resolve => {
      setTimeout(resolve, 0);
    });
    const status = answers.get(eventId) ?? 0;
    if (status < 200 || status > 299) throw new Error(`Delivery of ${message} is not confirmed`);
  } finally {
    stop?.();
  }
}
