import {
  completeAgentLeadFollowUp,
  scheduleAgentLeadFollowUp,
} from '@/actions/agent-crm-follow-up';
import type { AppLocale } from '@/i18n/locales';
import type { CrmLeadNextAction } from '@interdomestik/domain-crm/leads/follow-up';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { CheckCircle2, PlusCircle } from 'lucide-react';
import type { LeadDetailTranslator } from './AgentLeadDetailV2Page';

function formatFollowUpDate(value: string, locale: AppLocale) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function AgentLeadFollowUpCard({
  id,
  locale,
  nextAction,
  t,
}: Readonly<{
  id: string;
  locale: AppLocale;
  nextAction: CrmLeadNextAction;
  t: LeadDetailTranslator;
}>) {
  return (
    <Card data-testid="agent-lead-follow-up-card">
      <CardHeader>
        <CardTitle>{t('followUp.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {nextAction.kind === 'none' ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t('followUp.empty')}</p>
            <form action={scheduleAgentLeadFollowUp}>
              <input type="hidden" name="leadId" value={id} />
              <input type="hidden" name="subject" value={t('followUp.defaultSubject')} />
              <Button type="submit" size="sm" data-testid="agent-lead-schedule-follow-up">
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                {t('followUp.scheduleNow')}
              </Button>
            </form>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <p className="font-medium">{nextAction.subject}</p>
              <p className="text-sm text-muted-foreground">
                {nextAction.kind === 'follow_up_due'
                  ? t('followUp.dueNow')
                  : t('followUp.scheduled')}
                {' - '}
                {formatFollowUpDate(nextAction.scheduledAt, locale)}
              </p>
              {nextAction.description ? (
                <p className="mt-2 text-sm text-muted-foreground">{nextAction.description}</p>
              ) : null}
            </div>
            <form action={completeAgentLeadFollowUp}>
              <input type="hidden" name="leadId" value={id} />
              <input type="hidden" name="activityId" value={nextAction.activityId} />
              <input type="hidden" name="source" value={nextAction.source ?? 'legacy_activity'} />
              {nextAction.source === 'crm_task' && nextAction.expectedLifecycleVersion ? (
                <input
                  type="hidden"
                  name="expectedLifecycleVersion"
                  value={nextAction.expectedLifecycleVersion}
                />
              ) : null}
              <Button
                type="submit"
                size="sm"
                variant="outline"
                data-testid="agent-lead-complete-follow-up"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {t('followUp.complete')}
              </Button>
            </form>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
