import { useApiResource } from '../lib/useApiResource';
import { formatDateTime } from '../lib/format';
import { ChartCard, PageHeader } from '../components/ui/Primitives';

export default function AdminAuditLogs() {
  const { data, error, loading } = useApiResource('/admin/audit-logs?limit=200');
  const logs = data?.audit_logs ?? [];
  return (
    <>
      <PageHeader
        eyebrow="Administrator · Governance"
        title="Administrative audit logs"
        description={`${data?.total ?? 0} persisted administrative actions. Logs are restricted to administrators.`}
      />
      {error ? <div className="form-banner form-banner--error" role="alert">{error}</div> : null}
      <ChartCard title="Recent changes" subtitle="Actor, action, target and recorded details" flush>
        {loading && !data ? <p className="notice">Loading audit history…</p> : null}
        {!loading && logs.length === 0 ? <p className="notice">No administrative actions have been recorded.</p> : null}
        <div className="list-rows">
          {logs.map((log) => (
            <article key={log.id} className="list-row">
              <div className="list-row__main">
                <p className="list-row__title">{log.action}</p>
                <p className="list-row__sub">Actor {log.actorId}{log.targetUserId ? ` · User ${log.targetUserId}` : ''}</p>
                <p className="list-row__sub mono">{JSON.stringify(log.changes)}</p>
              </div>
              <span className="record-sub">{formatDateTime(log.timestamp)}</span>
            </article>
          ))}
        </div>
      </ChartCard>
    </>
  );
}
