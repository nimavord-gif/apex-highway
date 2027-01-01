interface SpeedLinesProps {
  intensity: number; // 0..1
  boosting: boolean;
}

/**
 * Lightweight radial SVG speed lines rendered only at high speeds or Nitro boost.
 * Uses pure CSS transform/opacity so it stays compositor-friendly.
 */
export function SpeedLines({ intensity, boosting }: SpeedLinesProps) {
  if (intensity <= 0.02) return null;

  const opacity = Math.min(0.65, intensity * (boosting ? 0.65 : 0.34));
  const strokeColor = boosting ? '#7dd3fc' : '#f5efe6';

  return (
    <div
      className="pointer-events-none fixed inset-0 z-10 overflow-hidden transition-opacity duration-150"
      style={{ opacity }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 1000 1000"
        className="speed-lines-active absolute left-1/2 top-1/2 h-[145vmax] w-[145vmax]"
        preserveAspectRatio="xMidYMid slice"
      >
        {Array.from({ length: 28 }).map((_, i) => {
          const angle = (i / 28) * Math.PI * 2;
          const inner = 315 + (i % 3) * 32;
          const outer = 520;
          const x1 = 500 + Math.cos(angle) * inner;
          const y1 = 500 + Math.sin(angle) * inner;
          const x2 = 500 + Math.cos(angle) * outer;
          const y2 = 500 + Math.sin(angle) * outer;
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={strokeColor}
              strokeWidth={boosting ? 1.8 : 1.1}
              strokeOpacity={0.35 + (i % 4) * 0.14}
              strokeLinecap="round"
            />
          );
        })}
      </svg>
    </div>
  );
}
