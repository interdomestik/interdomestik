import { LocalizedNotFound } from '@/components/localized-not-found';

/** Renders inside the admin shell, which owns the <main> landmark. */
export default function AdminNotFound(): Promise<React.JSX.Element> {
  return LocalizedNotFound({ frame: 'shell' });
}
