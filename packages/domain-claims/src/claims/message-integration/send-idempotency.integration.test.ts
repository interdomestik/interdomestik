import { it } from 'vitest';
import { describeKeyedMessageRls } from './send-idempotency.test-support';
import { keyedSendCases } from './send-idempotency.integration.test-support';

describeKeyedMessageRls('keyed message send on a real NOBYPASSRLS connection', () => {
  const cases = keyedSendCases();
  it('rolls back a failing SQL write and permits a clean same-key retry', cases.retryFailedWrite);
  it('replays the committed row when a same-key send waited on it', cases.replayCommit);
  it(
    'stores the waiting send itself when the competing insert rolls back',
    cases.storeAfterRollback
  );
  it(
    'fails closed when a stored key is resent with different content',
    cases.rejectDifferentContent
  );
});
