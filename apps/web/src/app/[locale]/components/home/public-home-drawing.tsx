import styles from './public-home-drawing.module.css';

export function PublicHomeDrawing() {
  return (
    <svg
      className={styles.landscape}
      viewBox="0 0 336 116"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="251" cy="42" r="32" fill="var(--home-sun)" />
      <path d="M0 77Q57 32 111 59T201 77Q285 35 336 59V116H0" fill="var(--home-hill-far)" />
      <path d="M0 88q91-52 181 5Q271 53 336 76v40H0" fill="var(--home-hill-mid)" />
      <path d="M0 105q68-30 171-6t165-5v22H0" fill="var(--home-hill-near)" />
      <g
        stroke="var(--home-drawing-outline)"
        strokeWidth="2.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path d="M78 88V46l34-26 34 26v42" fill="var(--home-house-front)" />
        <path d="M112 20h46l34 27v41h-46V46" fill="var(--home-house-side)" />
        <path d="M146 46h51l-36-29h-49L72 47" fill="var(--home-roof)" />
        <path d="M111 17 71 47M94 88V60h15v28" fill="var(--home-door)" />
        <path d="M121 55h12v13h-12zM158 54h17v14h-17z" fill="var(--home-windows)" />
        <path d="M37 85v-25M212 79V52M289 83V61" />
        <path
          d="M39 71c-23 0-17-35-3-39 12 3 24 39 3 39Zm172-12c-19 0-12-37 1-38 9 4 18 38-1 38Z"
          fill="var(--home-tree)"
        />
        <path d="M286 69c-17 0-12-29 2-34 8 1 25 34-2 34Z" fill="var(--home-tree-right)" />
        <path d="M167 94V78l11-5 15-19h34l20 18 20 6 4 16z" fill="var(--home-car)" />
        <path d="m188 73 10-14h12v14zm28 0V59h9l14 14z" fill="var(--home-windscreen)" />
        <circle cx="189" cy="94" r="9" fill="hsl(var(--home-surface))" />
        <circle cx="250" cy="94" r="9" fill="hsl(var(--home-surface))" />
        <path d="M157 102h131M54 88h36" />
      </g>
      <path
        d="M14 22q6-7 12 0 7-7 13 0M212 11q4-5 9 0 4-5 8 0"
        stroke="var(--home-birds)"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
