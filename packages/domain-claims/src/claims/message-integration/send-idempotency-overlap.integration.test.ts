import { overlap } from '../../../../database/test/pool-proof.fixture';
import { it } from 'vitest';
import { describeKeyedMessageRls } from './send-idempotency.test-support';
import { keyedSendCases } from './send-idempotency.integration.test-support';
overlap('send-idempotency', 2);
describeKeyedMessageRls('keyed message send on a real NOBYPASSRLS connection', () => {
  const cases = keyedSendCases();
  it(
    'serializes two actual sends on the claim, stores once and audits only the winner',
    cases.serializeSends,
    15_000
  );
  it(
    'admits the previous writer’s FK key-share while the new writer holds the claim lock',
    cases.admitKeyShare,
    10_000
  );
});
