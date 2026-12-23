
import { useRef } from 'react';

export function AppointmentShowcase({ children }) {
  const scene = useRef(null);
  const move = (event) => {
    if (event.pointerType !== 'mouse' || !window.matchMedia('(min-width: 900px) and (hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
    const bounds = scene.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return;
    const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height));
    event.currentTarget.style.setProperty('--scene-x', `${((.5 - y) * 5).toFixed(2)}deg`);
    event.currentTarget.style.setProperty('--scene-y', `${((x - .5) * 7).toFixed(2)}deg`);
  };
  const reset = (event) => {
    event.currentTarget.style.removeProperty('--scene-x');
    event.currentTarget.style.removeProperty('--scene-y');
  };
  return (
    <div ref={scene} className="clinic-photo-scene" onPointerMove={move} onPointerLeave={reset} onPointerCancel={reset}>
      <figure className="clinic-showcase-photo">
        <img src="/editorial/clinic-waiting-900.jpg" srcSet="/editorial/clinic-waiting-500.jpg 500w, /editorial/clinic-waiting-900.jpg 900w"
          sizes="(max-width: 899px) calc(100vw - 32px), 520px" alt="Empty clinic waiting room with chairs and plants"
          decoding="async" width="900" height="560" />
        <figcaption><span>Illustrative photo, not the demo clinic</span> <a href="https://www.pexels.com/photo/waiting-room-in-a-hospital-8459996/" target="_blank" rel="noreferrer">Los Muertos Crew</a></figcaption>
      </figure>
      <div className="clinic-showcase-board">{children}</div>
    </div>
  );
}

export function VisitPhoto() {
  return (
    <figure className="clinic-visit-photo">
      <img src="/editorial/visit-desk-700.jpg" width="700" height="467" loading="lazy" decoding="async" alt="Stethoscope, blank notepad and pen on a blue desk" />
      <figcaption>Illustrative photo · <a href="https://www.pexels.com/photo/black-stethoscope-near-the-blank-paper-7722680/" target="_blank" rel="noreferrer">Tara Winstead</a></figcaption>
    </figure>
  );
}
