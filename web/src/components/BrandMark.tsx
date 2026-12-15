/** The app mark: a checklist tile drawn in SVG (decorative). */
export function BrandMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 40"
      className="size-12 shrink-0 drop-shadow-lg"
    >
      <defs>
        <linearGradient id="brand-gradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="14" fill="url(#brand-gradient)" />
      <g
        fill="none"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        stroke="#ffffff"
      >
        <path d="M10 14.5l2.5 2.5 4.5-5" />
        <path d="M21 14.5h9" />
        <path d="M10 26l2.5 2.5 4.5-5" />
        <path d="M21 26h9" />
      </g>
    </svg>
  );
}
