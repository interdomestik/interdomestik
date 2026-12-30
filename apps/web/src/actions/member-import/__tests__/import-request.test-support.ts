import { vi } from 'vitest';

const request = vi.hoisted(() => ({ current: null as (() => Headers) | null }));

export function bindHeaders(read: (() => Headers) | null) {
  request.current = read;
}

export function readHeaders() {
  return request.current?.() ?? new Headers();
}

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(readHeaders()),
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), setUser: vi.fn(), setTag: vi.fn() }));
