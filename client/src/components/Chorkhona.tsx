/**
 * Chorkhona — the four nested squares of a Pamiri house skylight.
 * The neon motif shared by Aslisho's portfolio, Phrasebook and the Deve Reel.
 */
export function Chorkhona({
  size = 320,
  className = "",
  spin = true,
  glow = true,
  opacity = 1,
}: {
  size?: number;
  className?: string;
  spin?: boolean;
  glow?: boolean;
  opacity?: number;
}) {
  const squares = [0, 1, 2, 3];
  return (
    <svg
      width={size}
      height={size}
      viewBox="-100 -100 200 200"
      className={className}
      style={{ opacity, overflow: "visible" }}
      aria-hidden="true"
    >
      <defs>
        <filter id="chorkhona-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3.2" result="b1" />
          <feGaussianBlur stdDeviation="9" result="b2" />
          <feMerge>
            <feMergeNode in="b2" />
            <feMergeNode in="b1" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g filter={glow ? "url(#chorkhona-glow)" : undefined} fill="none" strokeLinejoin="round">
        {squares.map((k) => {
          const r = 92 * Math.pow(0.707, k);
          const rot = k % 2 === 0 ? 0 : 45;
          return (
            <g key={k} className={spin ? (k % 2 === 0 ? "chorkhona-spin" : "chorkhona-spin-rev") : undefined}>
              <rect
                x={-r / Math.SQRT2}
                y={-r / Math.SQRT2}
                width={(r * 2) / Math.SQRT2}
                height={(r * 2) / Math.SQRT2}
                transform={`rotate(${rot + 45})`}
                stroke={k % 2 === 0 ? "#f0a35e" : "#d9822b"}
                strokeWidth={2.2 - k * 0.25}
                strokeOpacity={0.95 - k * 0.12}
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
}
