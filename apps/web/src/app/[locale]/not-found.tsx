import { LocalizedNotFound } from '@/components/localized-not-found';

/** Stands alone: it replaces the frame of the page, for example after a refused role layout. */
export default function NotFound(): Promise<React.JSX.Element> {
  return LocalizedNotFound({ frame: 'none' });
}
