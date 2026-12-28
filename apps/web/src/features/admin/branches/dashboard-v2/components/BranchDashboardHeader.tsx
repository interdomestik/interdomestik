'use client';

import { HealthExplanationTooltip } from '@/components/health/health-explanation-tooltip';
import { GlassCard } from '@/components/ui/glass-card';
import { HealthProfile, severityStyles } from '@/features/admin/health/health-model';
import { Badge } from '@interdomestik/ui/components/badge';
import { cn } from '@interdomestik/ui/lib/utils';
import { useTranslations } from 'next-intl';

interface BranchDashboardHeaderProps {
  branch: {
    name: string;
    code: string;
    isActive: boolean;
  };
  health: HealthProfile;
  showTitle?: boolean;
}

export function BranchDashboardHeader({
  branch,
  health,
  showTitle = true,
}: Readonly<BranchDashboardHeaderProps>) {
  const t = useTranslations('admin.branches');
  const styles = severityStyles(health.severity);

  return (
    <GlassCard
      className={cn(
        'flex flex-col gap-4 border-l-4 p-6 break-normal md:flex-row md:items-center md:justify-between',
        styles.border
      )}
    >
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-3">
          {showTitle && (
            <h1 className="text-2xl font-bold tracking-tight" data-testid="branch-dashboard-title">
              {branch.name}
            </h1>
          )}
          <Badge
            variant="outline"
            className="shrink-0 whitespace-nowrap font-mono text-xs opacity-70"
          >
            {branch.code}
          </Badge>
          {!branch.isActive && <Badge variant="secondary">{t('status.inactive')}</Badge>}
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>{t('view_dashboard_subtitle')}</span>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <HealthExplanationTooltip severity={health.severity} subject="branch">
          <div className="flex items-center gap-4 cursor-pointer">
            <div className="flex flex-col md:items-end">
              <span className={cn('text-sm font-medium', styles.text)}>{t(health.labelKey)}</span>
              <span className="text-xs text-muted-foreground" data-testid="branch-health-score">
                {t('health_score', { score: health.score })}
              </span>
            </div>

            <div
              className={cn(
                'flex shrink-0 items-center justify-center w-12 h-12 rounded-full border-4 text-lg font-bold shadow-sm',
                styles.border,
                styles.text,
                'bg-background'
              )}
              data-testid="health-score"
            >
              {health.score}
            </div>
          </div>
        </HealthExplanationTooltip>
      </div>
    </GlassCard>
  );
}
