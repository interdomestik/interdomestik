// @vitest-environment node

import { getCurrentScope, NodeClient, defaultStackParser, type Event } from '@sentry/nextjs';
import { afterEach, expect, it } from 'vitest';

import { deliverAlert } from './deliver';

type Transport = ReturnType<ConstructorParameters<typeof NodeClient>[0]['transport']>;
const context = { level: 'error', tags: { pilot_trigger: 'proof' } } as const;

/** The real SDK client with a transport that answers as told. */
function useClient(send: Transport['send'], beforeSend?: () => Event | null) {
  const client = new NodeClient({
    dsn: 'https://testkey@sentry.example/123',
    integrations: [],
    stackParser: defaultStackParser,
    transport: () => ({ send, flush: () => Promise.resolve(true) }),
    ...(beforeSend ? { beforeSend: beforeSend as () => null } : {}),
  });
  client.init();
  getCurrentScope().setClient(client);
  return client;
}

afterEach(() => getCurrentScope().setClient(undefined));

it('returns when Sentry accepted this alert', async () => {
  useClient(() => Promise.resolve({ statusCode: 200 }));
  await expect(deliverAlert('pilot_trigger.proof', context)).resolves.toBeUndefined();
});

// In each of these cases `flush` itself answers true.
it.each<[string, Transport['send'], (() => null)?]>([
  ['a refused event', () => Promise.resolve({ statusCode: 500 })],
  ['an event held back by the rate limit', () => Promise.resolve({})],
  ['a broken connection', () => Promise.reject(new Error('synthetic network error'))],
  ['a filtered event', () => Promise.resolve({ statusCode: 200 }), () => null],
])('fails for %s', async (_label, send, beforeSend) => {
  const client = useClient(send, beforeSend);
  await expect(deliverAlert('pilot_trigger.proof', context)).rejects.toThrow('not confirmed');
  await expect(client.flush(100)).resolves.toBe(true);
});

it('fails without a client', async () => {
  await expect(deliverAlert('pilot_trigger.proof', context)).rejects.toThrow('not confirmed');
});
