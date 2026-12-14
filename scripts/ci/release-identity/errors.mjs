// Every refusal is an Error whose message is its stable code (the convention of migration-phase).
export function fail(code) {
  throw new Error(code);
}

export function codeOf(error) {
  return typeof error?.message === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/u.test(error.message)
    ? error.message
    : 'UNEXPECTED_FAILURE';
}

export const byCodeUnit = (a, b) => (a < b ? -1 : Number(a > b));
