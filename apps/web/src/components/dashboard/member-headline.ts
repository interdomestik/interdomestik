import styles from './member-home.module.css';

/** Short text is set as display; a long text or a long word steps down instead of filling the page. */
export function headlineClass(text: string) {
  const longestWord = Math.max(...text.split(/[\s-]+/u).map(word => word.length));
  if (text.length > 110 || text.split(/\r\n?|\n/u).length > 3)
    return `${styles.headline} ${styles.headlineText}`;
  const long = text.length > 24 || longestWord > 12;
  return `${long ? 'type-display-long' : 'type-display'} ${styles.headline}`;
}
