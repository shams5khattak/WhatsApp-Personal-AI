import { useEffect, useState, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import { motion } from 'motion/react';

export function usePrefersReducedMotion(userReducedMotion = false): boolean {
  const [systemReduced, setSystemReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = () => setSystemReduced(mq.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  return userReducedMotion || systemReduced;
}

interface LuxuryCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  elevated?: boolean;
  interactive?: boolean;
}

export function LuxuryCard({
  children,
  className = '',
  elevated = false,
  interactive = false,
  ...rest
}: LuxuryCardProps) {
  return (
    <div
      {...rest}
      className={`rounded-xl border lux-border transition-colors duration-150 ${
        elevated ? 'lux-surface-elevated' : 'lux-card'
      } ${interactive ? 'lux-card-hover' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

interface LuxuryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  children: ReactNode;
}

export function LuxuryButton({
  variant = 'secondary',
  className = '',
  children,
  ...rest
}: LuxuryButtonProps) {
  const variantClasses =
    variant === 'primary'
      ? 'lux-btn-primary font-semibold'
      : variant === 'danger'
        ? 'lux-btn-danger font-medium'
        : variant === 'ghost'
          ? 'text-[var(--lux-muted)] hover:text-[var(--lux-text)] hover:bg-[var(--lux-surface-interactive)] font-medium'
          : 'lux-btn-secondary font-medium';

  return (
    <button
      {...rest}
      className={`inline-flex items-center justify-center gap-2 rounded-lg text-sm whitespace-nowrap shrink-0 transition-transform duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lux-primary)] disabled:opacity-50 disabled:pointer-events-none ${variantClasses} ${className}`}
    >
      {children}
    </button>
  );
}

interface LuxuryCounterProps {
  value: number;
  reducedMotion?: boolean;
  className?: string;
  style?: CSSProperties;
}

export function LuxuryCounter({
  value,
  reducedMotion = false,
  className = '',
  style,
}: LuxuryCounterProps) {
  const isReduced = usePrefersReducedMotion(reducedMotion);
  const [displayValue, setDisplayValue] = useState<number>(value);

  useEffect(() => {
    if (isReduced || typeof window === 'undefined') {
      setDisplayValue(value);
      return;
    }

    const startVal = displayValue;
    if (startVal === value) return;

    const durationMs = 240;
    const startTime = performance.now();
    let frameId = 0;

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(startVal + (value - startVal) * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(step);
      }
    };

    frameId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frameId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, isReduced]);

  return (
    <span className={`font-mono-tabular ${className}`} style={style}>
      {displayValue}
    </span>
  );
}

interface LuxuryPanelProps {
  children: ReactNode;
  reducedMotion?: boolean;
  className?: string;
}

export function LuxuryPanel({
  children,
  reducedMotion = false,
  className = '',
}: LuxuryPanelProps) {
  const isReduced = usePrefersReducedMotion(reducedMotion);
  if (isReduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

interface LuxuryPriorityIndicatorProps {
  priority: 'critical' | 'high' | 'normal' | 'low';
  showConfidence?: number;
}

export function LuxuryPriorityText({
  priority,
  showConfidence,
}: LuxuryPriorityIndicatorProps) {
  const colorVar =
    priority === 'critical'
      ? 'var(--lux-danger)'
      : priority === 'high'
        ? 'var(--lux-warning)'
        : priority === 'normal'
          ? 'var(--lux-success)'
          : 'var(--lux-muted)';

  const label =
    priority === 'critical'
      ? 'Critical'
      : priority === 'high'
        ? 'High Priority'
        : priority === 'normal'
          ? 'Normal'
          : 'Low Priority';

  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap"
      style={{ color: colorVar }}
    >
      <span>{label}</span>
      {typeof showConfidence === 'number' && (
        <span className="font-mono-tabular opacity-80">
          · {Math.round(showConfidence * 100)}%
        </span>
      )}
    </span>
  );
}

export function LuxuryVoicePulse({
  active,
  reducedMotion = false,
  level = 0.4,
}: {
  active: boolean;
  reducedMotion?: boolean;
  level?: number;
}) {
  const isReduced = usePrefersReducedMotion(reducedMotion);
  const bars = [0.45, 0.8, 1.0, 0.7, 0.5];
  return (
    <span className="inline-flex items-center gap-0.5 h-4" aria-hidden="true">
      {bars.map((weight, idx) => {
        const scale = active ? Math.max(0.25, Math.min(1, weight * (0.5 + level))) : 0.25;
        return (
          <span
            key={idx}
            className="w-0.5 rounded-full bg-[var(--lux-primary)] transition-transform duration-150"
            style={{
              height: '14px',
              transform: isReduced
                ? `scaleY(${active ? 0.8 : 0.25})`
                : `scaleY(${scale})`,
            }}
          />
        );
      })}
    </span>
  );
}

export function LuxuryProgressRing({
  percent,
  size = 56,
  strokeWidth = 5,
  reducedMotion = false,
}: {
  percent: number;
  size?: number;
  strokeWidth?: number;
  reducedMotion?: boolean;
}) {
  const isReduced = usePrefersReducedMotion(reducedMotion);
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`${clamped}% completion rate`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--lux-border)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--lux-primary)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: isReduced ? 'none' : 'stroke-dashoffset 420ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        />
      </svg>
      <span className="absolute text-xs font-mono-tabular font-semibold lux-text">
        {clamped}%
      </span>
    </div>
  );
}
