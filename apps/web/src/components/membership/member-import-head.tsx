import { Link } from '@/i18n/routing';
import { PageHead } from '@interdomestik/ui';

/** The head of an import page: the page above by its name, title, one sentence, one quiet line. */
export function MemberImportHead({
  back,
  title,
  description,
  quiet,
}: Readonly<{
  back: Readonly<{ href: string; label: string }>;
  title: string;
  description?: string;
  quiet?: string;
}>) {
  return (
    <header>
      <PageHead linkAs={Link} back={back} title={title} description={description} />
      {quiet && <p className="type-small -mt-3 mb-5 max-w-[70ch] min-[900px]:-mt-5">{quiet}</p>}
    </header>
  );
}
