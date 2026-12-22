import { useId } from 'react';
import { motion } from 'framer-motion';

interface OdometerGaugeProps {
  percentage: number;
  label: string;
  size?: 'lg' | 'sm';
}

/**
 * Minimalist semi-circular odometer gauge rendered with crisp vector ticks,
 * recessed track, smoothly animated arc, and endpoint indicator cap that
 * responds to both hover and live percentage updates.
 */
export function OdometerGauge({ percentage, label, size = 'lg' }: OdometerGaugeProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `odometer-grad-${uid}`;
  const glowId = `odometer-glow-${uid}`;

  const clamped = Math.max(0, Math.min(100, percentage));
  const isMini = size === 'sm';

  const vbW = 240;
  const vbH = isMini ? 132 : 140;
  const cx = vbW / 2;
  const cy = isMini ? 114 : 122;
  const radius = isMini ? 84 : 92;
  const strokeWidth = isMini ? 13 : 15;

  const startX = cx - radius;
  const endX = cx + radius;
  const arcPath = `M ${startX} ${cy} A ${radius} ${radius} 0 0 1 ${endX} ${cy}`;

  const arcLength = Math.PI * radius;
  const targetOffset = arcLength * (1 - clamped / 100);

  const tickCount = isMini ? 14 : 22;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const ratio = i / tickCount;
    const angleRad = Math.PI - ratio * Math.PI;
    const isMajor = i % (isMini ? 7 : 11) === 0 || i === Math.round(tickCount / 2);
    const innerR = radius + (isMini ? 11 : 12);
    const outerR = innerR + (isMajor ? (isMini ? 6 : 8) : isMini ? 3.5 : 4.5);
    return {
      x1: cx + innerR * Math.cos(angleRad),
      y1: cy - innerR * Math.sin(angleRad),
      x2: cx + outerR * Math.cos(angleRad),
      y2: cy - outerR * Math.sin(angleRad),
      isMajor,
    };
  });

  const knobAngle = Math.PI - (clamped / 100) * Math.PI;
  const knobX = cx + radius * Math.cos(knobAngle);
  const knobY = cy - radius * Math.sin(knobAngle);

  return (
    <div
      className={isMini ? 'odometer-wrap portal-quiz-mini-wrap' : 'odometer-wrap'}
      role="img"
      aria-label={`${label}: ${clamped}%`}
    >
      <svg
        className="odometer-svg"
        viewBox={`0 0 ${vbW} ${vbH}`}
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--portal-rail-start)" />
            <stop offset="62%" stopColor="var(--portal-rail-mid)" />
            <stop offset="100%" stopColor="var(--portal-rail-end)" />
          </linearGradient>
          <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Precision odometer perimeter ticks */}
        <g stroke="var(--portal-gauge-tick)" strokeLinecap="round">
          {ticks.map((t, idx) => (
            <line
              key={idx}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              strokeWidth={t.isMajor ? 1.5 : 1}
            />
          ))}
        </g>

        {/* Recessed base track */}
        <path
          d={arcPath}
          stroke="var(--portal-gauge-track)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />

        {/* Animated active arc */}
        <motion.path
          d={arcPath}
          stroke={`url(#${gradId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={arcLength}
          initial={false}
          animate={{ strokeDashoffset: targetOffset }}
          transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
        />

        {/* Smoothly tracking endpoint indicator */}
        {clamped > 0 && (
          <motion.circle
            r={isMini ? 3.5 : 4.2}
            fill="var(--portal-ink-on-accent)"
            stroke="var(--portal-accent-bright)"
            strokeWidth={isMini ? 2 : 2.5}
            filter={`url(#${glowId})`}
            initial={false}
            animate={{ cx: knobX, cy: knobY, opacity: 1, scale: 1 }}
            transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
          />
        )}
      </svg>

      <div className="odometer-readout">
        <span className="odometer-value">
          {clamped}
          <span className="odometer-percent-sign">%</span>
        </span>
      </div>
    </div>
  );
}
