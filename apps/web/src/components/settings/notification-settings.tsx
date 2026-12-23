'use client';

import { Button } from '@interdomestik/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@interdomestik/ui/components/card';
import { Checkbox } from '@interdomestik/ui/components/checkbox';
import { Label } from '@interdomestik/ui/components/label';
import { Separator } from '@interdomestik/ui/components/separator';
import { Bell, Mail, MessageSquare, Smartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { syncPushSubscription } from '@/lib/pwa/push-subscription';
import {
  NotificationSettingsLoading,
  NotificationSettingsUnavailable,
} from './notification-settings-states';

import {
  getNotificationPreferences,
  updateNotificationPreferences,
  type NotificationPreferences,
} from '@/actions/user-settings';

interface NotificationSettingsProps {
  readonly initialPreferences?: Partial<NotificationPreferences>;
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  emailClaimUpdates: true,
  emailMarketing: false,
  emailNewsletter: true,
  pushClaimUpdates: true,
  pushMessages: true,
  inAppAll: true,
};

export function NotificationSettings({ initialPreferences }: NotificationSettingsProps) {
  const t = useTranslations('settings');
  const tCommon = useTranslations('common');
  const [isPending, startTransition] = useTransition();
  // Fail closed: the form opens only on a stored read. A failed or rejected read never shows
  // defaults, because saving them would overwrite what the member chose before.
  const [readState, setReadState] = useState<'loading' | 'failed' | 'ready'>(
    initialPreferences ? 'ready' : 'loading'
  );
  const [readAttempt, setReadAttempt] = useState(0);
  const [preferences, setPreferences] = useState<NotificationPreferences>({
    ...DEFAULT_PREFERENCES,
    ...initialPreferences,
  });

  const reportReadFailure = useEffectEvent(() => {
    setReadState('failed');
    toast.error(t('notifications.loadError'));
  });

  // Load preferences on mount (and on each retry) if not provided as props. The translator must not
  // be a dependency: the action's response renews the tenant cookie, so Next.js refreshes the route,
  // the refresh brings a new translator, and reading again would refresh the route without end.
  useEffect(() => {
    if (initialPreferences) return;
    let active = true;

    const loadPreferences = async () => {
      try {
        const result = await getNotificationPreferences();
        if (!active) return;
        if (result.success && result.preferences) {
          setPreferences(result.preferences);
          setReadState('ready');
          return;
        }
        reportReadFailure();
      } catch (error) {
        if (!active) return;
        console.error('Failed to load notification preferences:', error);
        reportReadFailure();
      }
    };

    loadPreferences();
    return () => {
      active = false;
    };
  }, [initialPreferences, readAttempt]);

  const retryRead = () => {
    setReadState('loading');
    setReadAttempt(attempt => attempt + 1);
  };

  const handleToggle = (key: keyof NotificationPreferences) => {
    setPreferences(prev => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleSave = () => {
    startTransition(async () => {
      const result = await updateNotificationPreferences(preferences);

      if (result.success) {
        const pushResult = await syncPushSubscription(preferences);
        if (!pushResult.ok) {
          toast.error(t('notifications.saveError'));
          return;
        }
        toast.success(t('notifications.saved'), {
          description: t('notifications.savedDescription'),
        });
      } else {
        toast.error(t('notifications.saveError'));
      }
    });
  };

  if (readState === 'failed') {
    return (
      <NotificationSettingsUnavailable
        title={t('notifications.title')}
        description={t('notifications.description')}
        message={t('notifications.loadError')}
        retryLabel={tCommon('tryAgain')}
        onRetry={retryRead}
      />
    );
  }

  if (readState === 'loading') {
    return (
      <NotificationSettingsLoading
        title={t('notifications.title')}
        description={t('notifications.description')}
      />
    );
  }

  return (
    <Card className="border-border/50 bg-card/30 backdrop-blur-md shadow-premium relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-primary/5 pointer-events-none" />
      <CardHeader>
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 shrink-0 text-muted-foreground" />
          <CardTitle className="min-w-0 text-xl font-semibold [overflow-wrap:anywhere]">
            {t('notifications.title')}
          </CardTitle>
        </div>
        <CardDescription>{t('notifications.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Email Notifications */}
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
            <h4 className="text-sm font-medium">{t('notifications.email.title')}</h4>
          </div>

          <div className="ml-6 space-y-3">
            <div className="flex items-center space-x-3">
              <Checkbox
                id="email-claim-updates"
                checked={preferences.emailClaimUpdates}
                onCheckedChange={() => handleToggle('emailClaimUpdates')}
              />
              <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                <Label htmlFor="email-claim-updates" className="cursor-pointer">
                  {t('notifications.email.claimUpdates')}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t('notifications.email.claimUpdatesHint')}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-3">
              <Checkbox
                id="email-newsletter"
                checked={preferences.emailNewsletter}
                onCheckedChange={() => handleToggle('emailNewsletter')}
              />
              <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                <Label htmlFor="email-newsletter" className="cursor-pointer">
                  {t('notifications.email.newsletter')}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t('notifications.email.newsletterHint')}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-3">
              <Checkbox
                id="email-marketing"
                checked={preferences.emailMarketing}
                onCheckedChange={() => handleToggle('emailMarketing')}
              />
              <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                <Label htmlFor="email-marketing" className="cursor-pointer">
                  {t('notifications.email.marketing')}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t('notifications.email.marketingHint')}
                </p>
              </div>
            </div>
          </div>
        </div>

        <Separator />

        {/* Push Notifications */}
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 shrink-0 text-muted-foreground" />
            <h4 className="text-sm font-medium">{t('notifications.push.title')}</h4>
          </div>

          <div className="ml-6 space-y-3">
            <div className="flex items-center space-x-3">
              <Checkbox
                id="push-claim-updates"
                checked={preferences.pushClaimUpdates}
                onCheckedChange={() => handleToggle('pushClaimUpdates')}
              />
              <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                <Label htmlFor="push-claim-updates" className="cursor-pointer">
                  {t('notifications.push.claimUpdates')}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t('notifications.push.claimUpdatesHint')}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-3">
              <Checkbox
                id="push-messages"
                checked={preferences.pushMessages}
                onCheckedChange={() => handleToggle('pushMessages')}
              />
              <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                <Label htmlFor="push-messages" className="cursor-pointer">
                  {t('notifications.push.messages')}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t('notifications.push.messagesHint')}
                </p>
              </div>
            </div>
          </div>
        </div>

        <Separator />

        {/* In-App Notifications */}
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" />
            <h4 className="text-sm font-medium">{t('notifications.inApp.title')}</h4>
          </div>

          <div className="ml-6 space-y-3">
            <div className="flex items-center space-x-3">
              <Checkbox
                id="in-app-all"
                checked={preferences.inAppAll}
                onCheckedChange={() => handleToggle('inAppAll')}
              />
              <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                <Label htmlFor="in-app-all" className="cursor-pointer">
                  {t('notifications.inApp.all')}
                </Label>
                <p className="text-xs text-muted-foreground">{t('notifications.inApp.allHint')}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Save Button */}
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          <Button
            onClick={handleSave}
            disabled={isPending || readState !== 'ready'}
            className="h-auto min-h-10 max-w-full whitespace-normal shadow-lg hover:shadow-primary/25 transition-all duration-300"
          >
            {isPending ? t('notifications.saving') : t('notifications.save')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
