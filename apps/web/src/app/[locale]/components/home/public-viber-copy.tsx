'use client';

import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

type PublicViberCopyProps = Readonly<{ className: string; number: string }>;

/**
 * Viber documents no link that opens a chat by phone number, so the number is copied instead.
 * It stays readable beside the button for a browser that refuses the clipboard.
 */
export function PublicViberCopy({ className, number }: PublicViberCopyProps) {
  const t = useTranslations('hero.publicEntry');
  const [outcome, setOutcome] = useState<'copied' | 'failed' | null>(null);

  const copyNumber = async () => {
    try {
      await navigator.clipboard.writeText(number);
      setOutcome('copied');
    } catch {
      setOutcome('failed');
    }
  };

  const Icon = outcome === 'copied' ? Check : Copy;
  const message = outcome === 'copied' ? t('viberCopied') : t('viberCopyFailed');
  return (
    <>
      <button
        type="button"
        data-testid="public-help-viber"
        onClick={copyNumber}
        // Copying needs JavaScript; without it the number beside stays readable.
        className={`${className} [@media(scripting:none)]:!hidden`}
      >
        <span className="min-w-0">{t('viberAction')}</span>
        <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
      </button>
      <output className="block text-sm empty:hidden">{outcome ? message : null}</output>
    </>
  );
}
