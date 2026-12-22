import { Refusal } from './protocol.server';

const refusedAs = (error: unknown, code: Refusal['code']) =>
  error instanceof Refusal && error.code === code;

/**
 * The recovery rule both portals share. An answer comes from the exact own receipt, then from the
 * authorized current state that the caller read, and is otherwise unknown. `read` returns the
 * receipt's answer, or null when no receipt is visible.
 */
export function receiptFirst<T>(read: () => Promise<T | null>) {
  /** An incomplete or failed read proves neither a commit nor a rollback. */
  const exact = async () => {
    try {
      return await read();
    } catch (error) {
      if (refusedAs(error, 'forbidden')) throw error;
      throw new Refusal('unknown');
    }
  };
  /** Looks once more before a negative answer: an overlapping write may have committed. */
  const orRecorded = async (error: unknown) => {
    const found = await exact().catch((readError: unknown) => {
      // A read that is refused after an ambiguous write does not settle it.
      throw refusedAs(error, 'unknown') ? error : readError;
    });
    if (found) return found;
    throw error;
  };
  return { exact, orRecorded };
}
