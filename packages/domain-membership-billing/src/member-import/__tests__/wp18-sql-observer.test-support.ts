import type { DisposableClient } from '../../../../database/src/disposable-client';
import { startSql } from './wp18-timing.test-support';

type Query = {
  executed: boolean;
  string?: string;
  handle(): Promise<void>;
  resolve(value: unknown): void;
  reject(error: unknown): void;
};

function sqlstate(error: unknown) {
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' && /^[0-9A-Z]{5}$/u.test(code) ? code : undefined;
}

/** Observe the driver already used by this guarded client, without running the lazy sample. */
export function sqlObserver() {
  const restore = new Map<Query, () => void>();
  return {
    attach(client: DisposableClient) {
      const prototype = Object.getPrototypeOf(client.unsafe('')) as Query;
      if (restore.has(prototype)) return;
      const { handle } = prototype;
      prototype.handle = function (this: Query) {
        if (!this.executed) {
          const record = startSql();
          const { resolve, reject } = this;
          this.resolve = value => {
            if (this.string) record(this.string);
            resolve.call(this, value);
          };
          this.reject = error => {
            if (this.string) record(this.string, sqlstate(error));
            reject.call(this, error);
          };
        }
        return handle.call(this);
      };
      restore.set(prototype, () => {
        prototype.handle = handle;
      });
    },
    restore() {
      for (const stop of restore.values()) stop();
    },
  };
}
