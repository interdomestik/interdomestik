// Performance rehearsal: who takes part and where. A target that is not on this list is refused.
const STAGING = 'staging.interdomestik.com';
const LOCAL = /^(?:localhost|127\.0\.0\.1|(?:[a-z]+\.)?127\.0\.0\.1\.nip\.io)$/u;
const FIELDS = ['id', 'tenant', 'role', 'locale', 'origin', 'email', 'caseId'];
const isRole = role => role === 'member' || role === 'staff';
const TENANTS = new Set(['mk', 'ks']);

/** 'local' or 'staging'; anything else throws. Production is never a target. */
export function targetKind(origin) {
  const url = new URL(origin);
  if (url.origin !== origin) throw new Error('A session needs a bare origin');
  if (LOCAL.test(url.hostname)) return 'local';
  if (url.protocol === 'https:' && url.hostname === STAGING && !url.port) return 'staging';
  throw new Error('The rehearsal runs only on a local server or on the staging door');
}

/** Checks a roster file: one entry per session, one target kind for all of them. */
export function readRoster(text, { ownerRun }) {
  const sessions = JSON.parse(text);
  if (!Array.isArray(sessions) || sessions.length === 0) throw new Error('The roster is empty');
  for (const session of sessions) {
    const missing = FIELDS.filter(field => typeof session[field] !== 'string' || !session[field]);
    if (missing.length > 0) throw new Error(`A session lacks ${missing.join(', ')}`);
    if (!isRole(session.role) || !TENANTS.has(session.tenant)) {
      throw new Error(`Session ${session.id}: unknown role or tenant`);
    }
  }
  if (new Set(sessions.map(session => session.id)).size !== sessions.length) {
    throw new Error('Two sessions share an id');
  }
  const kinds = new Set(sessions.map(session => targetKind(session.origin)));
  if (kinds.size !== 1) throw new Error('All sessions need the same target');
  const hosted = kinds.has('staging');
  // R-24: an agent never writes to staging. The owner starts a hosted run and says so.
  if (hosted && !ownerRun) throw new Error('A staging run needs --owner-run, started by the owner');
  const accounts = new Set(sessions.map(session => session.email.trim().toLowerCase()));
  if (hosted && accounts.size !== sessions.length) {
    throw new Error('Each staging session needs an account of its own');
  }
  return { sessions, hosted };
}
