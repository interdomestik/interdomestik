import { isAccountTabLeaving, readAccountTabMarker } from '@/lib/account-tab-browser';

export type AccountAnswer = 'same' | 'unconfirmed' | 'other' | 'stale';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const QUESTION_LIMIT_MS = 10_000;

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
  const elements = template.content.querySelectorAll<HTMLElement | SVGElement | MathMLElement>(
    '[data-viewer]'
  );
  const element = elements[0];
  // Some DOM implementations omit dataset on MathML elements.
  const viewer = element?.dataset?.viewer ?? element?.attributes.getNamedItem('data-viewer')?.value;
  if (elements.length !== 1 || viewer === undefined) return undefined;
  return viewer === '' || /^[a-f0-9]{24}$/.test(viewer) ? viewer : undefined;
}

type Ask = Readonly<{ expected: string; alive: () => boolean; signal: AbortSignal }>;

export async function readWithinImportDeadline<Value>(
  signal: AbortSignal,
  read: (signal: AbortSignal) => Promise<Value>
): Promise<Value | undefined> {
  if (signal.aborted || isAccountTabLeaving()) return undefined;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const stopped = new Promise<undefined>(resolve => {
    controller.signal.addEventListener('abort', () => resolve(undefined), { once: true });
  });
  const timer = setTimeout(abort, QUESTION_LIMIT_MS);
  const leaving = new MutationObserver(() => {
    if (isAccountTabLeaving()) abort();
  });
  leaving.observe(document.documentElement, { attributes: true });
  signal.addEventListener('abort', abort, { once: true });
  try {
    // Settle the lane even if a stalled fetch or body does not settle on abort.
    return await Promise.race([stopped, read(controller.signal)]);
  } finally {
    clearTimeout(timer);
    leaving.disconnect();
    signal.removeEventListener('abort', abort);
  }
}

/** Each import question has its own lifetime and leaves the shell's throttle alone. */
export async function askSamePerson({ expected, alive, signal }: Ask): Promise<AccountAnswer> {
  if (signal.aborted || !alive()) return 'stale';
  if (isAccountTabLeaving()) return 'unconfirmed';
  const marker = readAccountTabMarker();
  const present = await readWithinImportDeadline(signal, controllerSignal =>
    presentViewer(controllerSignal).catch(() => undefined)
  );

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
