export type SettingReason =
  | 'missing'
  | 'malformed'
  | 'too short'
  | 'placeholder'
  | 'same value as another secret'
  | 'host not trusted'
  | 'differs from the other origin'
  | 'differs from the build'
  | 'other project'
  | 'not the transaction pooler'
  | 'same login as the privileged address'
  | 'other database than the privileged address'
  | 'not the pilot entity'
  | 'not allowed';

export type SettingProblem = Readonly<{ name: string; reason: SettingReason }>;
export type SettingsEnv = Readonly<Record<string, string | undefined>>;

const MIN_SECRET_BYTES = 32;
const MIN_DISTINCT_CHARACTERS = 8;
const PLACEHOLDER = /change[-_ ]?me|placeholder|your[-_]|^(?:dev|test|example|secret)[-_]/iu;
const PROJECT_REF = /^[a-z]{20}$/u;
const TRANSACTION_POOLER_PORT = '6543';

/** The reason a secret is refused, or null. A value is never part of the answer. */
export function secretReason(value: string | undefined): SettingReason | null {
  if (!value?.trim()) return 'missing';
  if (value !== value.trim()) return 'malformed';
  if (new TextEncoder().encode(value).length < MIN_SECRET_BYTES) return 'too short';
  if (PLACEHOLDER.test(value) || new Set(value).size < MIN_DISTINCT_CHARACTERS) {
    return 'placeholder';
  }
  return null;
}

export function parseUrl(value: string | undefined): URL | null {
  try {
    return value?.trim() && value === value.trim() ? new URL(value) : null;
  } catch {
    return null;
  }
}

/** An https origin alone: no path, credentials, port, query or fragment. */
export function exactHttpsOrigin(value: string | undefined): URL | null {
  const url = parseUrl(value);
  if (url?.protocol !== 'https:' || url.port || url.username || url.password) return null;
  return value === url.origin || value === `${url.origin}/` ? url : null;
}

// The domain is split at its first dot after the first character, so no input is tried twice.
const MAIL_ADDRESS = /^[^\s<>@]+@[^\s<>@][^\s<>@.]*\.[^\s<>@]+$/u;
const NAMED_SENDER = /^[^<>]+<([^<>]+)>$/u;

/** `name@example.test` alone, or after a name as `Name <name@example.test>`. */
export function isSenderAddress(value: string): boolean {
  return MAIL_ADDRESS.test(NAMED_SENDER.exec(value)?.[1] ?? value);
}

/** The hosted project a public project URL names. */
export function projectRefOf(value: string | undefined): string | null {
  const url = exactHttpsOrigin(value);
  if (!url?.hostname.endsWith('.supabase.co')) return null;
  const ref = url.hostname.slice(0, -'.supabase.co'.length);
  return PROJECT_REF.test(ref) ? ref : null;
}

export type DatabaseAddress = Readonly<{
  login: string;
  projectRef: string | null;
  database: string;
  transactionPooler: boolean;
}>;

/** The driver sends these query names at login, where they replace what the address shows. */
const LOGIN_OVERRIDES = ['user', 'database'];

/** What a run-time database address says about itself, without its password. */
export function databaseAddress(value: string | undefined): DatabaseAddress | null {
  const url = parseUrl(value);
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol)) return null;
  if (!url.hostname || !url.username || !url.password || url.pathname.length < 2) return null;
  if (LOGIN_OVERRIDES.some(name => url.searchParams.has(name))) return null;
  const separator = url.username.lastIndexOf('.');
  const suffix = separator < 0 ? '' : url.username.slice(separator + 1);
  const pooled = url.hostname.endsWith('.pooler.supabase.com') && PROJECT_REF.test(suffix);
  const direct = /^db\.([a-z]{20})\.supabase\.co$/u.exec(url.hostname)?.[1] ?? null;
  return {
    login: pooled ? url.username.slice(0, separator) : url.username,
    projectRef: pooled ? suffix : direct,
    database: url.pathname.slice(1),
    transactionPooler: url.port === TRANSACTION_POOLER_PORT,
  };
}
