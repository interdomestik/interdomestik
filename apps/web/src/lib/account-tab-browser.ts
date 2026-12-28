import { createClientUuidV4 } from '@/lib/client-request-id';

export const ACCOUNT_TAB_MARKER = 'account-tab:v1';

const LEAVING_ATTRIBUTE = 'data-account-tab-leaving';

export function disarmAccountTabUnloadWarning() {
  document.documentElement.setAttribute(LEAVING_ATTRIBUTE, '');
}

export function isAccountTabLeaving(): boolean {
  return document.documentElement.hasAttribute(LEAVING_ATTRIBUTE);
}

export function readAccountTabMarker(): string | null {
  try {
    return window.localStorage.getItem(ACCOUNT_TAB_MARKER);
  } catch {
    return null;
  }
}

export function writeAccountTabMarker(viewer: string) {
  try {
    window.localStorage.setItem(ACCOUNT_TAB_MARKER, viewer);
  } catch {
    // Storage may be blocked. Focus and page events still check the session.
  }
}

export function markAccountTabSignedOut() {
  writeAccountTabMarker(`out:${createClientUuidV4()}`);
}
