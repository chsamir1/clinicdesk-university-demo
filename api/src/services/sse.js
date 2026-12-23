// Server-sent events for open panels (P-R04). Payloads hold ids only.
import { bus } from './core.js';

export function sseStream(req, res, filter) {
  res.status(200);
  res.set({
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.flushHeaders?.();
  res.write('retry: 5000\n\n');
  res.write(`event: ready\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);

  const onBooking = (event) => {
    if (!filter(event)) return;
    res.write(`event: booking\ndata: ${JSON.stringify(event)}\n\n`);
  };
  bus.on('booking', onBooking);
  const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), 25000);
  req.on('close', () => {
    clearInterval(keepAlive);
    bus.off('booking', onBooking);
  });
}
