import { useEffect, useRef, useState } from 'react';

/**
 * Live updates (P-R04): server-sent events from the API. If the stream fails,
 * the caller polls every 15 seconds. Returns 'live' | 'reconnecting'.
 */
export function useLive(url, onEvent) {
  const [state, setState] = useState('reconnecting');
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    if (typeof EventSource === 'undefined') return undefined;
    let es;
    let closed = false;
    let retry;
    const open = () => {
      es = new EventSource(url, { withCredentials: true });
      es.addEventListener('ready', () => setState('live'));
      es.addEventListener('booking', (e) => {
        setState('live');
        try {
          handler.current?.(JSON.parse(e.data));
        } catch {
          /* ignore bad event */
        }
      });
      es.onerror = () => {
        setState('reconnecting');
        es.close();
        if (!closed) retry = setTimeout(open, 10000);
      };
    };
    open();
    return () => {
      closed = true;
      clearTimeout(retry);
      es?.close();
    };
  }, [url]);
  return state;
}

export function LiveIndicator({ state }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm" role="status">
      <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-pill ${state === 'live' ? 'bg-moss' : 'bg-amber'}`} />
      {state === 'live' ? 'Live' : 'Reconnecting'}
    </span>
  );
}
