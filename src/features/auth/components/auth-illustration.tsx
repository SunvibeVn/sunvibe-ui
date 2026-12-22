/**
 * Brand illustration for the auth pages: two apartment buildings. Drawn in the V9-19 tokens only
 * (design-system-foundation spec 5.6): fills and strokes are token utilities, the gradient stops token variables in classes.
 */
export function AuthIllustration({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 300" className={className} role="img" aria-label="Apartment buildings">
      <defs>
        <linearGradient id="auth-illus-brand" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" className="[stop-color:var(--color-accent)]" />
          <stop offset="100%" className="[stop-color:var(--color-ink)]" />
        </linearGradient>
        <linearGradient id="auth-illus-cool" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" className="[stop-color:var(--color-ink-muted)]" />
          <stop offset="100%" className="[stop-color:var(--color-accent)]" />
        </linearGradient>
      </defs>

      <ellipse cx="200" cy="268" rx="170" ry="14" className="fill-ink" fillOpacity="0.06" />

      {/* Tall glass tower */}
      <rect x="78" y="58" width="104" height="208" rx="14" className="fill-surface stroke-line" />
      {[0, 1, 2, 3, 4, 5].map((row) =>
        [0, 1, 2].map((col) => (
          <rect
            key={`t-${row}-${col}`}
            x={94 + col * 28}
            y={78 + row * 28}
            width="18"
            height="14"
            rx="3"
            fill={(row + col) % 4 === 1 ? "url(#auth-illus-cool)" : undefined}
            className={(row + col) % 4 === 1 ? undefined : "fill-line"}
          />
        )),
      )}

      {/* Gradient apartment block */}
      <rect x="192" y="118" width="124" height="148" rx="14" fill="url(#auth-illus-brand)" />
      {[0, 1, 2].map((row) =>
        [0, 1, 2].map((col) => (
          <rect
            key={`a-${row}-${col}`}
            x={208 + col * 34}
            y={136 + row * 30}
            width="22"
            height="16"
            rx="3"
            className="fill-surface"
            fillOpacity="0.35"
          />
        )),
      )}
      <rect x="240" y="226" width="28" height="40" rx="5" className="fill-surface" fillOpacity="0.45" />
    </svg>
  );
}
