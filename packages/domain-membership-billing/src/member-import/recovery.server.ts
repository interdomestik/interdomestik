import { Refusal } from './protocol.server';

const refusedAs = (error: unknown, code: Refusal['code']) =>
  error instanceof Refusal && error.code === code;

/**
 * A command that wrote nothing refuses a replaced assignment like a lost one. A fresh authorized
 * read tells them apart: only a target that is still out of reach stays `forbidden`.
 */
export async function commandCode(code: Refusal['code'], read: () => Promise<unknown>) {
  if (code !== 'forbidden') return code;
  try {
    await read();
    return 'conflict';
  } catch (error) {
    return error instanceof Refusal ? error.code : code;
  }
}

/** An incomplete or failed read proves neither a commit nor a rollback. */
async function orUnknown<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (refusedAs(error, 'forbidden')) throw error;
    throw new Refusal('unknown');
  }
}

/**
 * The recovery rule both portals share. The assignment can be replaced between any two reads, so an
 * answer never combines them: a visible own receipt answers first. Without one, a recorded target
 * leaves a refused attempt `unknown`, whoever recorded it. A refusal stands only while nothing is
 * recorded. `receipt` reads the exact own receipt and `state` the authorized recorded state; both
 * return null when they see none.
 */
export function recovery<T, State>(
  receipt: () => Promise<T | null>,
  state: () => Promise<State | null>
) {
  const exact = () => orUnknown(receipt);
  /** The state comes after a first receipt read, which waits for an overlapping attempt. */
  async function look(error: unknown): Promise<{ own: T } | { state: State } | null> {
    try {
      const own = await exact();
      if (own !== null) return { own };
      const recorded = await orUnknown(state);
      if (recorded === null) return null;
      // Recorded after the first read, perhaps by this attempt. The receipt is read last.
      const last = await exact();
      return last === null ? { state: recorded } : { own: last };
    } catch (readError) {
      // A read that is refused after an ambiguous write does not settle it.
      throw refusedAs(error, 'unknown') ? error : readError;
    }
  }
  /** The own receipt, or null while nothing is recorded. Any other record is `unknown`. */
  async function settled(error?: unknown): Promise<T | null> {
    const found = await look(error);
    if (!found) return null;
    if ('own' in found) return found.own;
    throw new Refusal('unknown');
  }
  /** Answers a refused attempt. */
  async function refused(error: unknown): Promise<T> {
    const own = await settled(error);
    if (own !== null) return own;
    throw error;
  }
  /** Answers a refused renewal, which may also return the authorized recorded state. */
  async function renewed(error: unknown): Promise<T | State> {
    const found = await look(error);
    if (!found) throw error;
    return 'own' in found ? found.own : found.state;
  }
  return { exact, settled, refused, renewed };
}
