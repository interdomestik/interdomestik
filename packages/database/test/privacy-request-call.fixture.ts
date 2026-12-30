import type postgres from 'postgres';
import { runSequentially } from './in-order';

export type PrivacyNotice = postgres.Notice;

const input = {
  request: "nullif(current_setting('privacy_input.request', true), '')",
  proof: "nullif(current_setting('privacy_input.proof', true), '')",
  digest: "nullif(current_setting('privacy_input.digest', true), '')",
  confirmations: "current_setting('privacy_input.confirmations', true)::text[]",
  generation: "nullif(current_setting('privacy_input.generation', true), '')::integer",
  found: "nullif(current_setting('privacy_input.found', true), '')::integer",
  step: "nullif(current_setting('privacy_input.step', true), '')",
  nonce: "nullif(current_setting('privacy_input.nonce', true), '')::uuid",
} as const;

const statement = {
  review: `select item, name, n::int as n, facts from public.privacy_review(${input.request})`,
  approve: `select public.privacy_approve(${input.request}, ${input.proof}, ${input.digest}, ${input.confirmations})`,
  export: `select * from public.privacy_export(${input.request})`,
  record: `select public.privacy_record_role_check(${input.request}, ${input.generation}, ${input.found}) as status`,
  recordChallenge: `select public.privacy_record_role_check(${input.request}, ${input.generation}, ${input.found}, ${input.step}, ${input.nonce}) as status`,
} as const;
export type PrivacyCommand = keyof typeof statement;

export type PrivacyInput = Partial<Record<keyof typeof input, string>> & { request: string };

export type CommandConnection = <T>(
  onNotice: (notice: postgres.Notice) => void,
  work: (client: postgres.Sql) => Promise<T>
) => Promise<T>;

const connections = new WeakMap<postgres.Sql, CommandConnection>();

export function registerPrivacyCall(client: postgres.Sql, open: CommandConnection) {
  connections.set(client, open);
}

type CallOptions<Row> = {
  timeout?: string;
  onNotice?: (notice: postgres.Notice) => void;
  whileRunning?: (pid: number, pending: Promise<Row[]>) => Promise<void>;
};

const safeLogging = {
  log_parameter_max_length: '0',
  log_parameter_max_length_on_error: '0',
  log_min_error_statement: 'panic',
  log_min_duration_statement: '-1',
  log_transaction_sample_rate: '0',
  auto_explain_log_min_duration: '-1',
  auto_explain_log_nested_statements: 'off',
  debug_print_parse: 'off',
  debug_print_rewritten: 'off',
  debug_print_plan: 'off',
  track_activities: 'off',
} as const;

/** Read the effective settings of this very connection before binding anything. */
async function preflight(sql: postgres.ISql) {
  const [settings] = await sql<(Record<string, string> & { pid: number })[]>`
    select pg_backend_pid() as pid, current_setting('log_parameter_max_length') as log_parameter_max_length,
      current_setting('log_parameter_max_length_on_error') as log_parameter_max_length_on_error,
      current_setting('log_min_error_statement') as log_min_error_statement,
      current_setting('log_min_messages') as log_min_messages,
      current_setting('log_min_duration_statement') as log_min_duration_statement,
      current_setting('log_statement') as log_statement,
      current_setting('log_min_duration_sample') as log_min_duration_sample,
      current_setting('log_statement_sample_rate') as log_statement_sample_rate,
      current_setting('log_transaction_sample_rate') as log_transaction_sample_rate,
      coalesce(nullif(current_setting('auto_explain.log_min_duration', true), ''), '-1') as auto_explain_log_min_duration,
      coalesce(nullif(current_setting('auto_explain.log_nested_statements', true), ''), 'off') as auto_explain_log_nested_statements,
      current_setting('debug_print_parse') as debug_print_parse,
      current_setting('debug_print_rewritten') as debug_print_rewritten,
      current_setting('debug_print_plan') as debug_print_plan,
      current_setting('track_activities') as track_activities`;
  if (
    Object.entries(safeLogging).some(([name, value]) => settings[name] !== value) ||
    !['warning', 'error', 'log', 'fatal', 'panic'].includes(settings.log_min_messages) ||
    settings.log_statement === 'all' ||
    (settings.log_min_duration_sample !== '-1' && settings.log_statement_sample_rate !== '0')
  ) {
    throw Object.assign(new Error('LOGGING'), { code: 'P1305' });
  }
  return settings.pid;
}

export async function bindPrivacyInputs(sql: postgres.ISql, values: PrivacyInput, timeout = '15s') {
  const pid = await preflight(sql);
  await sql`select set_config('statement_timeout', ${timeout}, false)`;
  await runSequentially(Object.entries(values), async ([name, value]) => {
    const query = bindStatements.get(name);
    if (!query || typeof value !== 'string') throw new Error('Invalid privacy input');
    await sql.unsafe(query, [value]);
  });
  return pid;
}

const bindStatements: ReadonlyMap<string, string> = new Map(
  Object.keys(input).map(name => [
    name,
    `select set_config('privacy_input.${name}', $1, false) is not null`,
  ])
);

const fixedStatements: ReadonlyMap<string, string> = new Map(Object.entries(statement));

export function fixedPrivacyQuery(command: unknown) {
  const query = typeof command === 'string' ? fixedStatements.get(command) : undefined;
  if (!query) throw new Error('One fixed privacy command is required');
  return query;
}

export function confirmationArray(values: string[]) {
  const quoted = values.map(value => {
    const escaped = value.replaceAll(/["\\]/gu, String.raw`\$&`);
    return `"${escaped}"`;
  });
  return `{${quoted.join(',')}}`;
}

/** A fresh direct connection per invocation. Only the fixed final SELECT uses the simple protocol. */
export function privacyCall<Row extends postgres.Row>(
  client: postgres.Sql,
  command: PrivacyCommand,
  values: PrivacyInput,
  options?: Omit<CallOptions<Row>, 'whileRunning'>
): Promise<Row[]>;
export function privacyCall<Row extends postgres.Row>(
  client: postgres.Sql,
  command: PrivacyCommand,
  values: PrivacyInput,
  options: CallOptions<Row> & Required<Pick<CallOptions<Row>, 'whileRunning'>>
): Promise<void>;
export async function privacyCall<Row extends postgres.Row>(
  client: postgres.Sql,
  command: PrivacyCommand,
  values: PrivacyInput,
  options: CallOptions<Row> = {}
): Promise<Row[] | void> {
  // A client only selects an operation. It never supplies SQL or a batch of operations.
  const query = fixedPrivacyQuery(command);
  const open = connections.get(client);
  if (!open) throw new Error('A dedicated privacy login is required');
  return open(options.onNotice ?? (() => {}), async connection => {
    // Reserve the actual socket so a disconnect between preflight and binding cannot reconnect.
    const sql = await connection.reserve();
    try {
      const pid = await bindPrivacyInputs(sql, values, options.timeout);
      if (!options.whileRunning) return [...(await sql.unsafe<Row[]>(query).simple())];
      const pending = sql
        .unsafe<Row[]>(query)
        .simple()
        .then(rows => [...rows]);
      // Keep a handler attached while the observer waits for the challenge or arranges a lock.
      void pending.catch(() => undefined);
      await options.whileRunning(pid, pending);
    } finally {
      sql.release();
    }
  });
}
