import { fmtClock } from '../lib/format.js';

/**
 * The slot ribbon (Section 11.2): a day as a ruler of slot ticks. Free slots are
 * teal tint with a solid tick; taken slots are hatched in clay and cannot be
 * selected. Used on the booking page, the home page and the doctor day view.
 */
export function Ribbon({ slots, selected, onSelect, label = 'Time slots', showNames = false, wrap = false }) {
  if (!slots?.length) return null;
  return (
    <ul className={`ribbon ${wrap ? 'ribbon-wrap' : ''}`} aria-label={label} tabIndex={!onSelect && !wrap ? 0 : undefined}>
      {slots.map((s) => {
        const clock = fmtClock(s.start);
        if (s.state === 'free' && onSelect) {
          const on = selected === s.start;
          return (
            <li key={s.start}>
              <button
                type="button"
                className="tick tick-free"
                aria-pressed={on}
                aria-label={`${clock}, free`}
                onClick={() => onSelect(s.start)}
              >
                {clock}
              </button>
            </li>
          );
        }
        const word = s.state === 'free' ? 'free' : s.state === 'taken' ? 'taken' : 'not available';
        const cls = s.state === 'free' ? 'tick-free' : s.state === 'taken' ? 'tick-taken' : 'tick-unavailable';
        return (
          <li key={s.start} className={`tick ${cls} ${showNames && s.patientName ? 'tick-named' : ''}`} aria-label={`${clock}, ${word}${showNames && s.patientName ? `, ${s.patientName}` : ''}`} title={showNames && s.patientName ? s.patientName : undefined}>
            <span aria-hidden="true">{clock}</span>
            {showNames && s.patientName && <span aria-hidden="true" className="tick-name">{s.patientName.split(/\s+/).slice(-2).join(' ')}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function RibbonKey({ className = 'mt-2' }) {
  return (
    <p className={`flex flex-wrap items-center gap-4 text-xs text-muted ${className}`} aria-hidden="true">
      <span className="inline-flex items-center gap-2"><span className="key-free" /> Free</span>
      <span className="inline-flex items-center gap-2"><span className="key-taken" /> Taken</span>
    </p>
  );
}
