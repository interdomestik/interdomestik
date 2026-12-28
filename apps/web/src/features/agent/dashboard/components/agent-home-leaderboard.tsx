'use client';

import { LeaderboardCard } from '@/components/agent/leaderboard-card';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import styles from './agent-home.module.css';

export function AgentHomeLeaderboard({ label }: Readonly<{ label: string }>) {
  const [open, setOpen] = useState(false);
  return (
    <details
      id="agent-leaderboard"
      className={styles.disclosure}
      onToggle={event => setOpen(event.currentTarget.open)}
    >
      <summary className={styles.summary}>
        <span className={styles.label}>{label}</span>
        <ChevronDown aria-hidden="true" className={styles.chevron} />
      </summary>
      {open && <LeaderboardCard />}
    </details>
  );
}
