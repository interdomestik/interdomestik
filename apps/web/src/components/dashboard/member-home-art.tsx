import styles from './member-home-hero.module.css';

export function DocumentRequestArt() {
  return (
    <svg
      aria-hidden="true"
      className={styles.art}
      data-testid="member-document-art"
      viewBox="0 0 212 153"
      fill="none"
    >
      <ellipse cx="108" cy="79" rx="99" ry="66" fill="hsl(var(--primary-mark))" />
      <ellipse cx="106" cy="126" rx="60" ry="5" fill="hsl(var(--primary) / .15)" />
      <g stroke="hsl(var(--primary))" strokeWidth="2.5" strokeLinejoin="round">
        <path
          d="M75 24h44l28 28v68H75a9 9 0 0 1-9-9V33a9 9 0 0 1 9-9Z"
          fill="hsl(var(--surface))"
        />
        <path d="M119 24v28h28Z" fill="hsl(var(--primary-soft))" />
        <path d="M84 65h44m-44 14h44m-44 14h30" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export function OpenCasesArt() {
  return (
    <svg
      aria-hidden="true"
      className={styles.art}
      data-testid="member-open-cases-art"
      viewBox="0 0 212 153"
      fill="none"
    >
      <ellipse cx="108" cy="79" rx="99" ry="66" fill="hsl(var(--primary-mark))" />
      <ellipse cx="106" cy="125" rx="65" ry="5" fill="hsl(var(--primary) / .15)" />
      <path
        d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"
        transform="translate(34 4) scale(6)"
        fill="hsl(var(--primary-soft))"
        stroke="hsl(var(--primary))"
        strokeWidth=".55"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChassisPhotoArt() {
  return (
    <svg
      aria-hidden="true"
      className={styles.art}
      data-testid="member-chassis-art"
      viewBox="0 0 212 153"
      fill="none"
    >
      <ellipse cx="108" cy="79" rx="99" ry="66" fill="hsl(var(--primary-mark))" />
      <circle cx="68" cy="60" r="47" fill="hsl(var(--primary) / .13)" />
      <path d="M9 112Q61 98 102 113t102-3v14H9Z" fill="hsl(var(--primary) / .3)" />
      <ellipse cx="104" cy="129" rx="92" ry="6" fill="hsl(var(--primary) / .2)" />
      <g
        stroke="hsl(var(--foreground))"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="36" y="105" width="21" height="23" rx="5" fill="hsl(var(--muted-700))" />
        <rect x="144" y="105" width="21" height="23" rx="5" fill="hsl(var(--muted-700))" />
        <path
          d="m41 73 12-34q2-6 10-6h76q7 0 10 7l12 33 8 9 2 27q0 8-8 8H38q-8 0-8-8l2-27Z"
          fill="hsl(var(--primary) / .8)"
        />
        <path d="m50 70 11-28h79l11 28Z" fill="hsl(var(--primary-soft))" />
        <path d="m74 47-8 17m20-17-8 17" stroke="hsl(var(--primary) / .3)" strokeWidth="4" />
        <path d="M40 85l19 3 5 9H40Zm123 0-19 3-5 9h24Z" fill="hsl(var(--surface))" />
        <path d="M76 90h50l-4 8H80Z" fill="hsl(var(--foreground))" />
        <path
          d="M55 107h91M42 68l-3-8H26l2 7 14 3m116-2 4-8h13l-2 7-14 3"
          fill="hsl(var(--primary-mark))"
        />
        <rect x="83" y="103" width="36" height="9" rx="2" fill="hsl(var(--surface))" />
        <path d="M144 98l25 31q7 7 14-4 1-3-3-7l-25-28" fill="hsl(var(--primary) / .5)" />
        <circle cx="140" cy="68" r="34" fill="hsl(var(--surface))" />
        <circle
          cx="140"
          cy="68"
          r="28"
          stroke="hsl(var(--primary) / .3)"
          fill="hsl(var(--primary-soft))"
        />
        <rect
          x="118"
          y="56"
          width="44"
          height="24"
          rx="4"
          fill="hsl(var(--surface))"
          strokeWidth="2"
        />
        <path
          d="m123 73 3-10 3 10m-5-3h4m3-7h6l-4 10m7-10v10m6-10-6 6m2-2 4 6m3-8q1-3 4-2t1 5l-5 5h6"
          strokeWidth="1.6"
        />
        <path d="M39 22v12m-6-6h12m123-17v12m-6-6h12m14 23v8m-4-4h8" stroke="hsl(var(--primary))" />
      </g>
    </svg>
  );
}
