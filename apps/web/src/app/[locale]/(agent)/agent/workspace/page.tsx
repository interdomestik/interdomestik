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
  const [t, contactRequests] = await Promise.all([
    getTranslations({ locale, namespace: 'agent.workspace' }),
    readAgentContactPage(),
  ]);

  return (
    <div
      className="container min-w-0 space-y-6 py-6 [overflow-wrap:anywhere]"
      data-testid="agent-pro-shell"
    >
      {/* Header with Switch to Lite */}
      <div className="flex min-w-0 flex-col items-start gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-muted-foreground mt-2">{t('subtitle')}</p>
        </div>
        <Button asChild variant="outline" className="h-auto min-h-10 gap-2 whitespace-normal py-2">
          <Link href="/agent/members" data-testid="agent-switch-lite">
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
            {t('switch_to_lite')}
          </Link>
        </Button>
      </div>

      {contactRequests !== undefined ? (
        <AgentContactPanel initial={{ page: contactRequests }} />
      ) : null}

      {/* Pro Tools Grid */}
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
                  {t(`cards.${card.id}.title`)}
                </CardTitle>
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </CardHeader>
              <CardContent>
                <div className="text-sm font-medium">{t(`cards.${card.id}.headline`)}</div>
                <p className="mb-4 mt-1 text-sm text-muted-foreground">
                  {t(`cards.${card.id}.description`)}
                </p>
                {card.disabled ? (
                  <Button
                    disabled
                    variant="secondary"
                    className="h-auto min-h-10 w-full whitespace-normal py-2"
                  >
                    {t(`cards.${card.id}.action_text`)}
                  </Button>
                ) : (
                  <Button asChild className="h-auto min-h-10 w-full whitespace-normal py-2">
                    <Link href={card.href || '#'}>{t(`cards.${card.id}.action_text`)}</Link>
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
