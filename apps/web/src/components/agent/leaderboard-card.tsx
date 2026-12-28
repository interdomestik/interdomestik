'use client';

import { getAgentLeaderboard, type LeaderboardEntry } from '@/actions/leaderboard';
import type { ActionResult, LeaderboardData } from '@/actions/leaderboard';
import { Button } from '@interdomestik/ui';
import { Avatar, AvatarFallback, AvatarImage } from '@interdomestik/ui/components/avatar';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui/components/card';
import { Skeleton } from '@interdomestik/ui/components/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@interdomestik/ui/components/tabs';
import { Crown, Medal, Trophy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';

const PERIODS = ['week', 'month', 'all'] as const;
type Period = (typeof PERIODS)[number];

const RANK_ICONS = {
  1: <Trophy className="h-4 w-4 text-yellow-500" />,
  2: <Medal className="h-4 w-4 text-gray-400" />,
  3: <Medal className="h-4 w-4 text-amber-600" />,
};

const RANK_COLORS = {
  1: 'bg-gradient-to-r from-yellow-50 to-yellow-100 border-yellow-200',
  2: 'bg-gradient-to-r from-gray-50 to-gray-100 border-gray-200',
  3: 'bg-gradient-to-r from-amber-50 to-amber-100 border-amber-200',
};

export function LeaderboardCard({
  initialResult,
}: Readonly<{
  initialResult?: ActionResult<LeaderboardData>;
}>) {
  const t = useTranslations('agent.leaderboard');
  const tList = useTranslations('common.officeList');
  const initialData = initialResult?.success ? initialResult.data : null;
  const hasInitialData = initialData !== null;
  const [period, setPeriod] = useState<Period>(initialData?.period ?? 'month');
  const [entries, setEntries] = useState<LeaderboardEntry[]>(initialData?.topAgents ?? []);
  const [currentUserRank, setCurrentUserRank] = useState<number | null>(
    initialData?.currentUserRank ?? null
  );
  const [isLoading, setIsLoading] = useState(!hasInitialData);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const skeletonId = useId();
  const hasHydratedRef = useRef(false);

  useEffect(() => {
    if (!hasHydratedRef.current) {
      hasHydratedRef.current = true;
      if (hasInitialData) return;
    }

    // Only the answer for the period on screen counts; a failed read is said, never shown as empty.
    let current = true;
    async function load() {
      setIsLoading(true);
      setFailed(false);
      try {
        const result = await getAgentLeaderboard(period);
        if (!current) return;
        if (result.success) {
          setEntries(result.data.topAgents);
          setCurrentUserRank(result.data.currentUserRank);
        } else {
          setFailed(true);
        }
      } catch (error) {
        console.error('Failed to load leaderboard:', error);
        if (current) setFailed(true);
      } finally {
        if (current) setIsLoading(false);
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [attempt, hasInitialData, period]);

  const renderContent = () => {
    if (isLoading) {
      return [0, 1, 2, 3, 4].map(i => (
        <Skeleton key={`${skeletonId}-${i}`} className="h-12 w-full" /> // NOSONAR
      ));
    }
    if (failed) {
      return (
        <div role="alert" className="space-y-3 py-2 text-center">
          <p className="text-sm">{tList('readFailed')}</p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => setAttempt(value => value + 1)}
          >
            {tList('retry')}
          </Button>
        </div>
      );
    }
    if (entries.length === 0) {
      return <p className="text-sm text-muted-foreground text-center py-4">{t('noData')}</p>;
    }
    return entries.map(entry => (
      <div
        key={entry.agentId}
        className={`flex flex-wrap items-center gap-3 p-2 rounded-lg border transition-all ${
          entry.isCurrentUser
            ? 'ring-2 ring-primary ring-offset-1 bg-primary/5'
            : RANK_COLORS[entry.rank as keyof typeof RANK_COLORS] || 'bg-muted/30'
        }`}
      >
        {/* Rank */}
        <div className="w-6 shrink-0 text-center font-bold text-sm">
          {RANK_ICONS[entry.rank as keyof typeof RANK_ICONS] || (
            <span className="text-muted-foreground">{entry.rank}</span>
          )}
        </div>

        {/* Avatar */}
        <Avatar className="h-8 w-8">
          <AvatarImage src={entry.agentImage || undefined} />
          <AvatarFallback className="text-xs">
            {entry.agentName.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>

        {/* Name */}
        <div className="min-w-0 flex-[1_1_7rem] break-words">
          <p className="text-sm font-medium">
            {entry.agentName}
            {entry.isCurrentUser && <span className="ml-1 text-xs text-primary">({t('you')})</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {entry.dealCount} {t('deals')}
          </p>
        </div>

        {/* Earnings */}
        <div className="ml-auto min-w-0 max-w-full break-words text-right">
          <p className="text-sm font-bold text-green-600">€{entry.totalEarned.toFixed(2)}</p>
        </div>
      </div>
    ));
  };

  return (
    <Card className="relative z-10 min-w-0">
      <Tabs value={period} onValueChange={v => setPeriod(v as Period)}>
        <CardHeader className="px-[min(1.5rem,7%)] pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-sm font-medium flex min-w-0 items-center gap-2">
              <Crown className="h-4 w-4 shrink-0 text-yellow-500" />
              {t('title')}
            </CardTitle>
            <TabsList
              aria-label={t('title')}
              className="h-auto max-w-full flex-wrap justify-start bg-muted-100 text-foreground dark:bg-muted-700"
            >
              <TabsTrigger
                value="week"
                className="min-h-11 min-w-11 max-w-full whitespace-normal px-2 text-xs"
              >
                {t('week')}
              </TabsTrigger>
              <TabsTrigger
                value="month"
                className="min-h-11 min-w-11 max-w-full whitespace-normal px-2 text-xs"
              >
                {t('month')}
              </TabsTrigger>
              <TabsTrigger
                value="all"
                className="min-h-11 min-w-11 max-w-full whitespace-normal px-2 text-xs"
              >
                {t('allTime')}
              </TabsTrigger>
            </TabsList>
          </div>
        </CardHeader>
        <CardContent className="px-[min(1.5rem,7%)]">
          {PERIODS.map(value => (
            <TabsContent
              key={value}
              value={value}
              forceMount
              hidden={value !== period}
              className="mt-0 space-y-2"
            >
              {value === period && (
                <>
                  {renderContent()}
                  {!isLoading && !failed && currentUserRank && currentUserRank > 10 && (
                    <div className="pt-2 border-t mt-2">
                      <p className="text-xs text-center text-muted-foreground">
                        {t('yourRank')}: <span className="font-bold">#{currentUserRank}</span>
                      </p>
                    </div>
                  )}
                </>
              )}
            </TabsContent>
          ))}
        </CardContent>
      </Tabs>
    </Card>
  );
}
