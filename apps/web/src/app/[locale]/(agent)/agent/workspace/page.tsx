import officeList from '@/components/ops/office-list.module.css';
import { AgentContactPanel } from '@/features/office-agent-contact/agent-contact-panel';
import { readAgentContactPage } from '@/features/office-agent-contact/read.server';
import { Link } from '@/i18n/routing';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { ArrowLeft, BarChart3, FileText, LucideIcon, Users } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { getAgentWorkspaceNavCore } from './_core';

const ICON_MAP: Record<string, LucideIcon> = {
  users: Users,
  'file-text': FileText,
  'bar-chart': BarChart3,
};

export default async function AgentWorkspacePage({
  params,
}: Readonly<{
  params: Promise<{ locale: string }>;
}>): Promise<React.JSX.Element> {
  const { locale } = await params;
  // Purity: Page fetches data/context, then delegates to core
  const data = getAgentWorkspaceNavCore({});
  const [t, tOffice, contactRequests] = await Promise.all([
    getTranslations({ locale, namespace: 'agent.workspace' }),
    getTranslations({ locale, namespace: 'nav.office' }),
    readAgentContactPage(),
  ]);

  return (
    <div
      className={`${officeList.targets} container min-w-0 space-y-6 py-6 [overflow-wrap:anywhere]`}
      data-testid="agent-pro-shell"
    >
      <div className="flex min-w-0 flex-col items-start gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl font-bold tracking-tight">{tOffice('requests')}</h1>
        <Button asChild variant="outline" className="h-auto min-h-11 gap-2 whitespace-normal py-2">
          <Link href="/agent/members" data-testid="agent-switch-lite">
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
            {tOffice('members')}
          </Link>
        </Button>
      </div>

      {contactRequests !== undefined ? (
        <AgentContactPanel initial={{ page: contactRequests }} />
      ) : null}

      <div className="grid min-w-0 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {data.cards.map(card => {
          const Icon = ICON_MAP[card.iconRequest] || FileText;
          return (
            <Card
              key={card.id}
              className="min-w-0 bg-muted/30"
              data-testid={`workspace-card-${card.id}`}
            >
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle as="h2" className="text-base font-semibold">
                  {card.id === 'leads' ? tOffice('contacts') : t('cards.reports.title')}
                </CardTitle>
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </CardHeader>
              <CardContent>
                {card.disabled ? (
                  <>
                    <div className="text-sm font-medium">{t('cards.reports.headline')}</div>
                    <p className="mb-4 mt-1 text-sm text-muted-foreground">
                      {t('cards.reports.description')}
                    </p>
                    <Button
                      disabled
                      variant="secondary"
                      className="h-auto min-h-11 w-full whitespace-normal py-2"
                    >
                      {t('cards.reports.action_text')}
                    </Button>
                  </>
                ) : (
                  <Button asChild className="h-auto min-h-11 w-full whitespace-normal py-2">
                    <Link href={card.href || '#'}>{t('cards.leads.action_text')}</Link>
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
