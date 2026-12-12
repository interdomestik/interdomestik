import test from 'node:test';
import { withDomainPools } from './claim-correspondence-domain.fixture';
import { setup } from './claim-correspondence-inbound-pilot.fixture';
import { proveReceivedSet } from './claim-correspondence-inbound-receipt.fixture';
import { proveVaultRace } from './claim-correspondence-inbound-vault.fixture';
import { withRegisterDb } from './claim-correspondence.fixture';
import { overlap } from './pool-proof.fixture';

test('WP-12.1 overlapping vault reads and receipt writers', async t => {
  await withRegisterDb(
    t,
    async connections => {
      await setup(connections);
      await withDomainPools(connections.admin, connections.runtime, async () => {
        await t.test(
          'transfer before publication does not enter the former owner’s MK vault snapshot',
          () => proveVaultRace(connections)
        );
        await t.test('seals exactly the received set and preserves empty historical receipts', () =>
          proveReceivedSet(connections)
        );
      });
    },
    overlap('claim-correspondence-inbound-pilot', 2),
    true
  );
});
