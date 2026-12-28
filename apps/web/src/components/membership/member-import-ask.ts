import { isAccountTabLeaving, readAccountTabMarker } from '@/lib/account-tab-browser';

export type AccountAnswer = 'same' | 'unconfirmed' | 'other' | 'stale';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

async function presentViewer(signal: AbortSignal): Promise<string | undefined> {
  const response = await fetch('/account-tab', { cache: 'no-store', redirect: 'manual', signal });
  if (response.type === 'opaqueredirect' || REDIRECTS.has(response.status)) return '';
  if (
    response.status !== 200 ||
    !/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
  )
    return undefined;

  const template = document.createElement('template');
  template.innerHTML = await response.text();
  const elements = template.content.querySelectorAll('[data-viewer]');
  const viewer = elements[0]?.getAttribute('data-viewer');
  if (elements.length !== 1 || viewer == null) return undefined;
  return viewer === '' || /^[a-f0-9]{24}$/.test(viewer) ? viewer : undefined;
}

type Ask = Readonly<{ expected: string; alive: () => boolean; signal: AbortSignal }>;

/** Each import question has its own lifetime and leaves the shell's throttle alone. */
export async function askSamePerson({ expected, alive, signal }: Ask): Promise<AccountAnswer> {
  if (signal.aborted || !alive()) return 'stale';
  const marker = readAccountTabMarker();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const present = await presentViewer(controller.signal).catch(() => undefined);
  signal.removeEventListener('abort', abort);

  if (signal.aborted || !alive()) return 'stale';
  const currentMarker = readAccountTabMarker();
  if (
    isAccountTabLeaving() ||
    (currentMarker !== marker && currentMarker !== expected) ||
    present === undefined
  )
    return 'unconfirmed';
  return present !== '' && present === expected ? 'same' : 'other';
}
