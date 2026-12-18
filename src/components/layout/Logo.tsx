/** Product logo mark: globe with a search lens (own artwork, brand-token colours). */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden focusable="false" className={className}>
      <rect width="32" height="32" rx="8" fill="var(--brand)" />
      <g fill="none" stroke="var(--brand-fg)" strokeLinecap="round">
        <circle cx="14" cy="14" r="7.5" strokeWidth="2" />
        <path d="M6.8 14h14.4" strokeWidth="1.5" />
        <path d="M14 6.6c-2.4 2.1-3.6 4.6-3.6 7.4s1.2 5.3 3.6 7.4M14 6.6c2.4 2.1 3.6 4.6 3.6 7.4s-1.2 5.3-3.6 7.4" strokeWidth="1.5" />
        <path d="M19.8 19.8l5 5" strokeWidth="2.8" />
      </g>
    </svg>
  );
}

export const PRODUCT_NAME = 'Global Job Search';
