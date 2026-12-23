import styles from './member-home.module.css';

/** Short text is set very large; a long text or a long word steps down instead of filling the page. */
export function headlineClass(text: string) {
  const longestWord = Math.max(...text.split(/[\s-]+/u).map(word => word.length));
  if (text.length > 110) return `${styles.headline} ${styles.headlineText}`;
  if (text.length > 38 || longestWord > 12) return `${styles.headline} ${styles.headlineLong}`;
  return styles.headline;
}
