import type postgres from 'postgres';

/**
 * Sends one row through COPY FROM STDIN and reports the refusal of PostgreSQL. postgres.js ends the
 * stream only on success; a refusal after the last row reaches nothing but the query itself.
 */
export async function copyIn(tx: postgres.TransactionSql, target: string, row: readonly string[]) {
  const query = tx.unsafe(`copy ${target} from stdin`) as postgres.PendingQuery<postgres.Row[]> & {
    reject: (error: unknown) => void;
  };
  let refuse: (error: unknown) => void = () => undefined;
  const refused = new Promise<never>((_, reject) => {
    refuse = reject;
  });
  refused.catch(() => undefined);
  const reject = query.reject;
  query.reject = error => {
    refuse(error);
    reject(error);
  };
  const stream = await query.writable();
  const stored = new Promise<void>((resolve, fail) => {
    stream.once('finish', resolve);
    stream.once('error', fail);
  });
  stream.end(`${row.join('\t')}\n`);
  await Promise.race([stored, refused]);
}
