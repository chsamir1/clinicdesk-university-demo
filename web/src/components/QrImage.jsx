import { useEffect, useState } from 'react';
import { cssVar } from '../lib/format.js';

/** QR code generated in code (never from an online QR service). */
export function QrImage({ value, size = 220, label = 'Check-in QR code' }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let alive = true;
    import('qrcode').then(({ default: QR }) =>
      QR.toDataURL(value, { width: size, margin: 2, color: { dark: cssVar('--ink'), light: cssVar('--surface') } }).then((url) => alive && setSrc(url)),
    );
    return () => {
      alive = false;
    };
  }, [value, size]);
  if (!src) return <div className="skeleton" style={{ width: size, height: size }} aria-hidden="true" />;
  return <img src={src} width={size} height={size} alt={label} className="rounded-sm border border-line" />;
}
