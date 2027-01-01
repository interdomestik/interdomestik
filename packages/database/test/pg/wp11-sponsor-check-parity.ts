import type { TestContext } from 'node:test';
import { factKey } from '../journal-schema-parity.catalog';
import {
  type CatalogFacts,
  type ParityProblem,
  type Registry,
  REVIEWED_DRIFT,
} from '../journal-schema-parity.support';

const TERMINAL = 'sponsor_mail_outbox_terminal_check';
const DISPATCHING = 'sponsor_mail_outbox_dispatching_check';
const EXTRA = 'sponsor_mail_outbox_unexpected_check';
const checkKey = (name: string) => factKey('check', ['public', 'sponsor_mail_outbox', name]);

export type ParityMutation = { name: string; sql: string[]; expect: [string, ParityProblem][] };

export const sponsorCheckMutations: readonly ParityMutation[] = [
  {
    name: 'a wrong 0135 sponsor terminal CHECK',
    sql: [
      `alter table sponsor_mail_outbox drop constraint ${TERMINAL}`,
      `alter table sponsor_mail_outbox add constraint ${TERMINAL} check (true)`,
    ],
    expect: [[checkKey(TERMINAL), 'changed']],
  },
  {
    name: 'a missing 0135 sponsor dispatching CHECK',
    sql: [`alter table sponsor_mail_outbox drop constraint ${DISPATCHING}`],
    expect: [[checkKey(DISPATCHING), 'registry-missing']],
  },
  {
    name: 'an unexpected third 0135 sponsor CHECK',
    sql: [`alter table sponsor_mail_outbox add constraint ${EXTRA} check (true)`],
    expect: [[checkKey(EXTRA), 'unexplained']],
  },
];

export function reportSponsorChecks(
  t: TestContext,
  declared: CatalogFacts,
  built: CatalogFacts,
  registry: Registry
) {
  const terminal = REVIEWED_DRIFT.find(entry => entry.key === checkKey(TERMINAL));
  const dispatching = registry.objects.find(entry => entry.key === checkKey(DISPATCHING));
  t.diagnostic(
    JSON.stringify({
      terminal: {
        expectedDeclared: terminal?.declared,
        declared: declared.get(checkKey(TERMINAL)),
        expected: terminal?.built,
        built: built.get(checkKey(TERMINAL)),
      },
      dispatching: { expected: dispatching?.value, built: built.get(checkKey(DISPATCHING)) },
    })
  );
}
