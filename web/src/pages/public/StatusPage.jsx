import { useQuery } from '@tanstack/react-query';
import { get } from '../../api/client.js';
import { ErrorState, Loading, PageTitle } from '../../components/ui.jsx';
import { fmtDateTime } from '../../lib/format.js';
import { useTitle } from '../../hooks/useTitle.js';

const STATE_CLS = { Working: 'stamp-done', Slow: 'stamp-noshow', Down: 'stamp-failed', 'Not installed yet': 'stamp-cancelled' };

/** Public status page (Q-R04): a plain table with a state word and the check time. */
export function StatusPage() {
  const q = useQuery({ queryKey: ['status'], queryFn: () => get('/status'), refetchInterval: 30000 });
  useTitle('Service status');
  return (
    <div className="max-w-prose">
      <PageTitle sub="Each service is checked at most every 30 seconds.">Service status</PageTitle>
      {q.isPending && <Loading rows={4} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && (
        <>
          <table className="data-table">
            <thead>
              <tr><th scope="col">Service</th><th scope="col">State</th></tr>
            </thead>
            <tbody>
              {q.data.services.map((s) => (
                <tr key={s.key}>
                  <td>{s.name}</td>
                  <td><span className={`stamp ${STATE_CLS[s.state] || 'stamp-cancelled'}`}>{s.state}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-sm text-muted">Checked {fmtDateTime(q.data.checkedAt)}</p>
        </>
      )}
    </div>
  );
}
