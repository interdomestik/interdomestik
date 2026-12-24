import { getLocale, getTranslations } from 'next-intl/server';
import { BrandedNotFound, type NotFoundFrame } from './branded-not-found';

/** The not-found page in the language of the address. */
export async function LocalizedNotFound({
  frame,
}: Readonly<{ frame: NotFoundFrame }>): Promise<React.JSX.Element> {
  const [locale, t] = await Promise.all([getLocale(), getTranslations('common.notFound')]);
  return (
    <BrandedNotFound
      homeHref={`/${locale}`}
      scope="locale"
      frame={frame}
      copy={{
        title: t('title'),
        description: t('description'),
        backHome: t('backHome'),
      }}
    />
  );
}
