import { LocalizedNotFound } from '@/components/localized-not-found';

/** Renders between the public header and footer. */
export default function SiteNotFound(): Promise<React.JSX.Element> {
  return LocalizedNotFound({ frame: 'public' });
}
