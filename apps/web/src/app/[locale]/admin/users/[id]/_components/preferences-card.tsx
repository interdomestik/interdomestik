import { Badge } from '@interdomestik/ui/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui/components/card';
import { getTranslations } from 'next-intl/server';

interface PreferenceItem {
  readonly key: keyof NonNullable<PreferencesCardProps['preferences']>;
  readonly labelKey: string;
}

const PREFERENCE_Items: PreferenceItem[] = [
  { key: 'emailClaimUpdates', labelKey: 'preferences.email_claims' },
  { key: 'emailNewsletter', labelKey: 'preferences.email_newsletter' },
  { key: 'emailMarketing', labelKey: 'preferences.email_marketing' },
  { key: 'pushClaimUpdates', labelKey: 'preferences.push_claims' },
  { key: 'pushMessages', labelKey: 'preferences.push_messages' },
  { key: 'inAppAll', labelKey: 'preferences.in_app' },
];

interface PreferencesCardProps {
  readonly locale: string;
  readonly preferences: {
    readonly emailClaimUpdates?: boolean;
    readonly emailNewsletter?: boolean;
    readonly emailMarketing?: boolean;
    readonly pushClaimUpdates?: boolean;
    readonly pushMessages?: boolean;
    readonly inAppAll?: boolean;
  } | null;
}

export async function PreferencesCard({
  preferences,
  locale,
}: PreferencesCardProps): Promise<React.JSX.Element> {
  const t = await getTranslations({ locale, namespace: 'admin.member_profile' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });

  if (!preferences) {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h2">{t('sections.preferences')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="text-muted-foreground">{t('labels.preferences_unset')}</div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{t('sections.preferences')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="divide-y">
          {PREFERENCE_Items.map(item => {
            const isEnabled = preferences[item.key] ?? false;
            return (
              <div
                key={item.key}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
              >
                <span className="text-muted-foreground">{t(item.labelKey)}</span>
                <Badge variant={isEnabled ? 'default' : 'secondary'}>
                  {isEnabled ? tCommon('yes') : tCommon('no')}
                </Badge>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
