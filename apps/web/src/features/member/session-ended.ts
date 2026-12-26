/**
 * Whether the member is signed out now, asked after a call that got no answer: the door sends such
 * a call to the sign-in page. Without an answer here either, nothing is claimed.
 */
export async function sessionHasEnded(): Promise<boolean> {
  try {
    const response = await fetch('/api/auth/get-session', { cache: 'no-store' });
    return response.ok && (await response.json()) === null;
  } catch {
    // Offline: the session is not the reason.
    return false;
  }
}
