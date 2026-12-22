/** The approved WP-18 mark. Decorative: the brand link carries the name. */
export function PublicBrandMark({ className }: Readonly<{ className?: string }>) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 32 32">
      <path
        d="M9.8 4.6C5.7 7.3 3.6 11.3 3.6 16s2.1 8.7 6.2 11.4M22.2 4.6c4.1 2.7 6.2 6.7 6.2 11.4s-2.1 8.7-6.2 11.4"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="3.3"
      />
      <circle cx="16" cy="9.4" fill="currentColor" r="2.55" />
      <rect fill="currentColor" height="11" rx="2.2" width="4.4" x="13.8" y="14" />
    </svg>
  );
}
