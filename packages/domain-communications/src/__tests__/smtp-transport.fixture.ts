import { vi } from 'vitest';

// Resolve Nodemailer in the adapter's package so Vitest mocks its ESM import.
const createTransport = vi.hoisted(() => vi.fn());
vi.mock('nodemailer', () => ({ createTransport }));

export { createTransport };
