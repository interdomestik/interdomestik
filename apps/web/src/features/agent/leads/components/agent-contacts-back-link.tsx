'use client';

import { Link, usePathname } from '@/i18n/routing';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';

export function AgentContactsBackLink({ filteredView }: Readonly<{ filteredView: boolean }>) {
  const t = useTranslations('agent.leads_pro');
  const tHome = useTranslations('agent.home');
  const tOffice = useTranslations('nav.office');
  const fromHome = useSearchParams().get('from') === 'home';
  const isWorkspace = usePathname() === '/agent/workspace/leads';
  const contactsPath = isWorkspace ? '/agent/workspace/leads' : '/agent/leads';
  const back = filteredView
    ? { href: contactsPath, label: t('tabs.all') }
    : { href: '/agent/members', label: t('back_to_members') };
  if (isWorkspace && !filteredView) {
    back.href = '/agent/workspace';
    back.label = tOffice('requests');
  }
  if (fromHome && !filteredView) {
    back.href = '/agent#agent-today-contact';
    back.label = tHome('title');
  }
  return (
    <Link
      href={back.href}
      data-slot="page-head-back"
      data-testid="agent-pro-back-button"
      className="inline-flex min-h-11 w-fit items-center gap-2"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      {back.label}
    </Link>
  );
}
