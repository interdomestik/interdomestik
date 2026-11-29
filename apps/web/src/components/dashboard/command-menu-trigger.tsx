'use client';

import { notifySiblingNavigation } from '@/hooks/use-sibling-navigation-cancel';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input } from '@interdomestik/ui';
import { Search } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { FormEvent, useEffect, useMemo, useState } from 'react';

export function CommandMenuTrigger() {
  const t = useTranslations('dashboard.shell');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const searchKey = useMemo(() => {
    if (pathname?.includes('/agent/members')) {
      return 'q';
    }
    return 'search';
  }, [pathname]);

  useEffect(() => {
    const current = searchParams.get(searchKey) || '';
    setQuery(current);
  }, [searchKey, searchParams]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(open => !open);
      }
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const params = new URLSearchParams(searchParams.toString());
    if (query.trim()) {
      params.set(searchKey, query.trim());
    } else {
      params.delete(searchKey);
    }
    const next = params.toString();
    const href = next ? `${pathname}?${next}` : pathname;
    // This submit is explicit and immediate: announce it before the push so
    // coalesced list search work cannot supersede it afterwards.
    notifySiblingNavigation(href);
    router.push(href);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="outline"
        className="h-11 w-11 shrink-0 justify-center bg-card p-0 text-sm font-normal text-muted-foreground [@media(any-pointer:coarse)]:h-12 max-md:[@media(any-pointer:coarse)]:w-12 md:w-40 md:justify-start md:px-3 lg:w-64 dark:text-muted-300"
        onClick={() => setOpen(true)}
      >
        <Search aria-hidden="true" className="size-5 md:hidden" />
        <span className="sr-only md:not-sr-only md:min-w-0 md:truncate">
          {t('search_placeholder')}
        </span>
        <kbd
          aria-hidden="true"
          className="pointer-events-none ml-auto hidden h-5 shrink-0 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium md:flex"
        >
          <span className="text-xs">⌘</span>K
        </kbd>
      </Button>

      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{t('search_title')}</DialogTitle>
        </DialogHeader>
        <form className="space-y-3" onSubmit={handleSubmit}>
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <Input
              autoFocus
              value={query}
              placeholder={t('search_placeholder')}
              onChange={event => setQuery(event.target.value)}
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit">{t('search_action')}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
