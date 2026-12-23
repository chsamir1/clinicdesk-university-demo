/** Hand-drawn original ClinicDesk mark. The favicon uses the same shape. */
export function LogoMark({ size = 40, light = false, className = '' }) {
  const palette = light ? { tile: 'var(--demo-palette-26)', ink: 'var(--demo-palette-20)', accent: 'var(--demo-palette-27)' } : { tile: 'var(--demo-palette-20)', ink: 'var(--demo-palette-26)', accent: 'var(--demo-palette-98)' };
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={`clinic-logo ${className}`} style={{ width: size, height: size }} fill="none">
      <rect x="1" y="1" width="62" height="62" rx="14" fill={palette.tile} />
      <path d="M40 17h-8c-9 0-16 6.7-16 15s7 15 16 15h8" stroke={palette.ink} strokeWidth="5" strokeLinecap="round" />
      <path d="M43.5 25v14m-7-7h14" stroke={palette.accent} strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Logo lockup: the mark, the first word of the name in bold and the rest of
 * the name (or `sub`) on a small second line, e.g. 'ClinicDesk' / 'Family Clinic'.
 */
export function Wordmark({ name = 'ClinicDesk', sub, tone = 'ink', size = 40 }) {
  const onDark = tone === 'paper';
  const [first, ...rest] = String(name).trim().split(/\s+/);
  const second = sub ?? rest.join(' ');
  return (
    <span className="inline-flex items-center gap-3">
      <LogoMark size={size} light={onDark} />
      <span className="flex flex-col leading-none">
        <span className={`text-md font-bold tracking-tight ${onDark ? 'text-white' : 'text-ink'}`}>{first}</span>
        {second && ' '}
        {second && <span className={`mt-1 text-xs ${onDark ? 'text-teal-tint' : 'text-muted'}`}>{second}</span>}
      </span>
    </span>
  );
}
