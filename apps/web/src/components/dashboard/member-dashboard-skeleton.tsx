import styles from './member-home.module.css';
import task from './member-task.module.css';

/** The quiet outline of a member page while it loads; it announces nothing and promises no content. */
export function MemberDashboardSkeleton() {
  return (
    <div aria-hidden="true" className={styles.home} data-wp18-theme="member">
      <div className={`${styles.layout} ${styles.skeleton}`}>
        <div className={task.bars} data-size="large">
          <div />
          <div />
          <div />
        </div>
        <div className={task.bars}>
          <div />
          <div />
        </div>
      </div>
    </div>
  );
}
