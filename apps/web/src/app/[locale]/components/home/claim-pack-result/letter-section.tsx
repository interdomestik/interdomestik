'use client';

import type { ClaimPack } from '@interdomestik/domain-claims/claim-pack';
import { AlertTriangle, Copy, Download } from 'lucide-react';
import { useCallback, useState } from 'react';

import type { ResultCopy } from './result-copy';

const ACTION_CLASS =
  'inline-flex min-h-[3.125rem] w-full items-center justify-center gap-2 rounded-lg border border-[hsl(var(--border-strong))] bg-card px-4 py-2 font-[640] outline-none transition [overflow-wrap:anywhere] hover:border-primary focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none forced-colors:outline lg:w-auto';

export function LetterSection({
  letter,
  t,
}: Readonly<{ letter: ClaimPack['letter']; t: ResultCopy }>) {
  const [copyStatus, setCopyStatus] = useState('');
  const [copyError, setCopyError] = useState('');

  const handleCopy = useCallback(async () => {
    setCopyError('');
    setCopyStatus('');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(letter.body);
      setCopyStatus(t('letter.copied'));
    } catch {
      setCopyError(t('letter.copyError'));
    }
  }, [letter.body, t]);

  const handleDownload = useCallback(() => {
    const blob = new Blob([letter.body], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'complaint-letter.txt';
    anchor.click();
    URL.revokeObjectURL(url);
  }, [letter.body]);

  return (
    <section
      data-testid="claim-pack-letter"
      aria-labelledby="claim-pack-letter-heading"
      className="space-y-5 py-8"
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-2xl space-y-2">
          <h4
            id="claim-pack-letter-heading"
            className="text-[1.375rem] font-[670] leading-tight tracking-[-0.025em]"
          >
            {t('letter.heading')}
          </h4>
          <p className="text-muted-foreground">{t('letter.helper')}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-3 lg:flex-row">
          <button type="button" onClick={handleCopy} className={ACTION_CLASS}>
            <Copy aria-hidden="true" className="h-4 w-4" />
            {t('letter.copy')}
          </button>
          <button type="button" onClick={handleDownload} className={ACTION_CLASS}>
            <Download aria-hidden="true" className="h-4 w-4" />
            {t('letter.download')}
          </button>
        </div>
      </div>
      {letter.placeholders.length > 0 ? (
        <p className="flex items-start gap-2 text-base leading-6 text-warning-soft-foreground">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
          <span>
            {t('letter.placeholders')}{' '}
            <code className="font-sans">{letter.placeholders.join(', ')}</code>
          </span>
        </p>
      ) : null}
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {copyStatus}
      </p>
      {copyError ? (
        <p
          role="alert"
          className="rounded-lg border border-[hsl(var(--destructive))] bg-[hsl(var(--destructive-soft))] p-4 text-base text-[hsl(var(--destructive-soft-foreground))]"
        >
          {copyError}
        </p>
      ) : null}
      <pre className="whitespace-pre-wrap rounded-panel border border-border bg-card p-5 font-sans text-base leading-6 text-foreground [overflow-wrap:anywhere] sm:p-6">
        {letter.body}
      </pre>
    </section>
  );
}
