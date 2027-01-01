import { afterEach, beforeEach, vi } from 'vitest';
import * as disposable from '../../../../database/src/disposable-client';

const hotReads = [
  'select "membership_import_lists"."id", "membership_import_lists"."digest",',
  'select "membership_import_lists"."id", "membership_import_lists"."legal_entity_id",',
  'select "membership_import_assignments"."id", "membership_import_assignments"."legal_entity_id",',
  'select "membership_import_rows"."source_row", "membership_import_rows"."email_alias_key",',
];

type BeginWork = Parameters<disposable.DisposableClient['begin']>[1];

function prepareReads(client: disposable.DisposableClient) {
  // Each begin creates a transaction client. postgres.js caches statements on the connection.
  const wrap =
    (work: BeginWork): BeginWork =>
    tx => {
      const { unsafe } = tx;
      tx.unsafe = (query, params, options) =>
        params?.length &&
        options?.prepare === undefined &&
        hotReads.some(prefix => query.startsWith(prefix))
          ? unsafe(query, params, { ...options, prepare: true })
          : unsafe(query, params, options);
      return work(tx);
    };
  client.begin = new Proxy(client.begin, {
    apply(begin, _receiver, args: [BeginWork] | [string, BeginWork]) {
      return args.length === 1 ? begin(wrap(args[0])) : begin(args[0], wrap(args[1]));
    },
  });
}

export function installPreparedReads() {
  let restore: (() => void) | undefined;
  beforeEach(() => {
    const { withDisposableClient } = disposable;
    const spy = vi.spyOn(disposable, 'withDisposableClient');
    spy.mockImplementation((url, options, work) =>
      withDisposableClient(url, options, client => {
        if (options.applicationName === 'wp18_commands') prepareReads(client);
        return work(client);
      })
    );
    restore = () => spy.mockRestore();
  });
  afterEach(() => restore?.());
}
