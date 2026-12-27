import { notFound } from 'next/navigation';

/**
 * An address under a language that no page answers. Without this page Next.js uses the root
 * not-found, which stands outside the language segment and can only speak the default language.
 * Every real page wins over it. It must not wait for the request: only a prerendered page keeps the
 * status 404, a streamed one has already sent 200 with the frame.
 */
export default function MissingPage(): never {
  notFound();
}
