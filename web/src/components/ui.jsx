import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, CalendarX2, RotateCw } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { STAMPS, initials } from '../lib/format.js';

/** Page title with an optional line under it. Left-aligned (no centred hero). */
export function PageTitle({ children, sub, actions, level = 1 }) {
  const H = `h${level}`;
  return (
    <div className="clinic-page-title mb-5 flex flex-wrap items-end justify-between gap-3 md:mb-6">
      <div className="min-w-0">
        <H className={level === 1 ? 'text-xl md:text-2xl' : 'text-lg'}>{children}</H>
        {sub && <p className="mt-2 max-w-prose text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 no-print">{actions}</div>}
    </div>
  );
}

export function Stamp({ status, word }) {
  const s = STAMPS[status] || { word: status, cls: 'stamp-cancelled' };
  return <span className={`stamp ${s.cls}`}>{word || s.word}</span>;
}

export function ArrivedMark({ at }) {
  return <span className="stamp stamp-arrived" title={at ? `Arrived ${at}` : 'Arrived'}>Arrived</span>;
}

/** Loading placeholder shaped like the final content, so the page does not jump. */
export function Loading({ rows = 3, label = 'Loading' }) {
  return (
    <div role="status" aria-live="polite" className="ruled">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 py-4" aria-hidden="true">
          <div className="skeleton h-touch w-touch rounded-pill" />
          <div className="flex-1">
            <div className="skeleton mb-2 h-4 w-3/5" />
            <div className="skeleton h-3 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Empty({ children, action, icon, art = false }) {
  if (art) {
    return (
      <div className="card my-4 flex flex-col items-center gap-4 p-5 text-center md:flex-row md:p-6 md:text-left">
        <span className="clinic-empty-icon" aria-hidden="true">{icon || <CalendarX2 size={24} />}</span>
        <div>
          <p className="text-md font-bold">{children}</p>
          {action && <div className="mt-4">{action}</div>}
        </div>
      </div>
    );
  }
  return (
    <div className="my-4 flex items-start gap-3 rounded-lg border border-dashed border-mint-dot bg-surface p-4 md:p-5">
      <span className="mt-px shrink-0 text-teal" aria-hidden="true">{icon || <CalendarX2 size={22} />}</span>
      <div>
        <p>{children}</p>
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

/** Error state with a Retry button (A-R11). The message stays on the page. */
export function ErrorState({ error, onRetry }) {
  return (
    <div role="alert" className="banner banner-error my-4 flex flex-wrap items-start gap-3">
      <AlertTriangle aria-hidden="true" size={20} className="mt-1 text-brick" />
      <div className="flex-1">
        <p className="font-bold">{error?.status === 0 ? 'No connection' : 'Something went wrong'}</p>
        <p className="text-sm">{error?.message || 'Please try again.'}</p>
        {error?.requestId && <p className="text-xs text-muted">Request ID: {error.requestId}</p>}
      </div>
      {onRetry && (
        <button type="button" className="btn btn-quiet" onClick={onRetry}>
          <RotateCw size={18} aria-hidden="true" /> Retry
        </button>
      )}
    </div>
  );
}

/** Renders loading, error, empty or the content of a react-query result. */
export function QueryState({ query, empty, isEmpty, children, rows }) {
  if (query.isPending) return <Loading rows={rows} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (isEmpty?.(query.data)) return <Empty>{empty}</Empty>;
  return children(query.data);
}

export function Field({ label, error, hint, children, id: given }) {
  const auto = useId();
  const id = given || auto;
  const errId = `${id}-err`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field mb-4">
      <div className={hint ? 'field-row' : undefined}>
      <div>
        <label htmlFor={id} className="field-label">
          {label}
        </label>
        {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? 'true' : undefined })}
        {error && (
          <p id={errId} className="mt-1 text-sm font-bold text-brick" role="alert">
            {error}
          </p>
        )}
      </div>
      {hint && (
        <p id={hintId} className="field-hint mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      </div>
    </div>
  );
}

/** Confirmation inside the page for destructive actions (F-R14). */
export function Confirm({ trigger, title, body, confirmLabel = 'Confirm', danger = true, onConfirm, open: controlled, onOpenChange }) {
  const [inner, setInner] = useState(false);
  const open = controlled ?? inner;
  const setOpen = (o) => (onOpenChange ? onOpenChange(o) : setInner(o));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => { setOpen(o); setError(null); }}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink opacity-40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-32px)] max-w-prose -translate-x-1/2 -translate-y-1/2 rounded-lg bg-surface p-5 shadow-lift md:p-6">
          <Dialog.Title className="text-lg">{title}</Dialog.Title>
          <Dialog.Description className="mt-2">{body}</Dialog.Description>
          {error && <p className="mt-3 font-bold text-brick" role="alert">{error}</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Dialog.Close asChild>
              <button type="button" className="btn btn-quiet">Keep it</button>
            </Dialog.Close>
            <button
              type="button"
              className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await onConfirm();
                  setOpen(false);
                } catch (e) {
                  setError(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Working…' : confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function demoPortraitId(photoUrl) {
  return typeof photoUrl === 'string'
    ? photoUrl.match(/^\/illustrations\/doctors\/(aamir|bushra|hamza)\.webp$/)?.[1]
    : undefined;
}

export function Avatar({ name, photoUrl, srcSet, size = 56, ring = false }) {
  const portrait = demoPortraitId(photoUrl);
  if (portrait) {
    return <span className={`clinic-demo-portrait ${ring ? 'clinic-demo-portrait--ring' : ''}`} data-portrait={portrait} style={{ width: size, height: size }} aria-hidden="true" />;
  }
  if (photoUrl && !/^\/(?:illustrations|demo-doctors)\//.test(photoUrl)) {
    return (
      <img
        src={photoUrl}
        srcSet={srcSet || undefined}
        sizes={`${size}px`}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        className={`shrink-0 rounded-pill bg-teal-tint object-cover ${ring ? 'border-4 border-surface shadow-card' : ''}`}
        style={{ width: size, height: size }}
      />
    );
  }
  // Demo doctors use initials avatars drawn in code (U-R15).
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-pill bg-teal-tint font-serif font-semibold text-teal"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
    >
      {initials(name)}
    </span>
  );
}

export function Pager({ page, pages, onPage }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center gap-3">
      <button type="button" className="btn btn-quiet" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="tabular text-sm">Page {page} of {pages}</span>
      <button type="button" className="btn btn-quiet" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}

/** Warn before leaving with unsaved changes (E-R10). */
export function useUnsavedWarning(dirty) {
  useEffect(() => {
    if (!dirty) return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
}
