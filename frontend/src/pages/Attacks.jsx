import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { useApiResource } from '../lib/useApiResource';
import { formatDateTime, formatNumber } from '../lib/format';
import { Badge, Button, ChartCard, PageHeader, ProgressBar, SeverityBadge } from '../components/ui/Primitives';
import { BarSeries, SeverityStrip } from '../components/ui/Charts';
import DataTable from '../components/ui/DataTable';
import { Modal } from '../components/ui/Overlays';
import { SEVERITY_COLORS, SERIES_COLORS } from '../lib/colors';

const ATTACK_LABELS = {
  sql_injection: { name: 'SQL Injection', short: 'SQLi', mitre: 'T1190' },
  xss: { name: 'Cross-Site Scripting', short: 'XSS', mitre: 'T1059.007' },
  brute_force: { name: 'Brute Force', short: 'Brute force', mitre: 'T1110' },
  path_traversal: { name: 'Path Traversal', short: 'Traversal', mitre: 'T1083' },
  abnormal_request_rate: { name: 'Abnormal Request Rate', short: 'Rate anomaly', mitre: 'T1498' },
  command_injection: { name: 'Command Injection', short: 'Command injection', mitre: 'T1059' },
};

export default function Attacks() {
  const { range, isAdmin } = useApp();
  const { data: stats, error, loading } = useApiResource(`/security/stats?range=${range}`);
  const attacks = useMemo(
    () =>
      Object.entries(stats?.attack_details ?? {})
        .filter(([, details]) => details.occurrences > 0)
        .map(([id, details]) => {
          const label = ATTACK_LABELS[id] ?? { name: id.replaceAll('_', ' '), short: id, mitre: 'N/A' };
          const severityCounts = Object.entries(details.severity_counts ?? {}).map(([severity, count]) => ({
            severity,
            count,
          }));
          const severity = [...severityCounts].sort((a, b) => b.count - a.count)[0]?.severity ?? 'Low';
          return {
            id,
            name: label.name,
            short: label.short,
            mitre: label.mitre,
            severity,
            severityCounts,
            occurrences: details.occurrences,
            critical: details.critical_count,
            topEndpoint: details.top_endpoint ?? '—',
            endpoint: details.top_endpoint ?? '—',
            latest: details.latest,
            description: `${details.occurrences} event records persisted for this detection category in the selected range.`,
            mitigation: `${details.blocked_count} of ${details.occurrences} matching event records were blocked.`,
          };
        }),
    [stats],
  );
  const series = useMemo(
    () =>
      (stats?.daily_statistics ?? []).map((item) => ({
        ...item,
        label: item.date.slice(5),
        attacks: item.attacks,
        blocked: item.blocked,
      })),
    [stats],
  );
  const [active, setActive] = useState(null);
  const severity = useMemo(
    () =>
      Object.entries(stats?.severity_statistics ?? {}).map(([label, value]) => ({
        label,
        value,
        color: SEVERITY_COLORS[label],
      })),
    [stats],
  );
  const total = attacks.reduce((sum, attack) => sum + attack.occurrences, 0);

  const columns = [
    {
      key: 'name',
      header: 'Attack type',
      render: (row) => (
        <div className="cell-stack">
          <span className="record-title">{row.name}</span>
          <span className="record-sub mono">{row.mitre}</span>
        </div>
      ),
    },
    { key: 'severity', header: 'Typical severity', render: (row) => <SeverityBadge severity={row.severity} /> },
    {
      key: 'occurrences',
      header: 'Occurrences',
      align: 'right',
      render: (row) => <span className="mono">{formatNumber(row.occurrences)}</span>,
    },
    {
      key: 'latest',
      header: 'Last observed',
      align: 'right',
      render: (row) => (
        <span className="mono" style={{ fontSize: 11.5 }}>
          {row.latest ? formatDateTime(row.latest) : '—'}
        </span>
      ),
      sortValue: (row) => (row.latest ? new Date(row.latest).getTime() : 0),
    },
    {
      key: 'critical',
      header: 'Critical',
      align: 'right',
      render: (row) => <span className="mono" style={{ color: 'var(--red)' }}>{row.critical}</span>,
    },
    {
      key: 'topEndpoint',
      header: 'Most targeted endpoint',
      render: (row) => <span className="mono" style={{ fontSize: 11.5 }}>{row.topEndpoint}</span>,
    },
    {
      key: 'actions',
      header: '',
      sortable: false,
      align: 'right',
      render: (row) => (
        <Button size="sm" variant="ghost" onClick={() => setActive(row)}>
          Inspect
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow={isAdmin ? 'Administrator · Security operations' : 'Security monitoring'}
        title="Detected attacks"
        description={`${isAdmin ? 'Organisation-wide ' : ''}attack categories and counts derived from persisted security events.`}
        actions={
          <span className="inline">
            <Badge tone="critical" dot>
              {attacks.filter((attack) => attack.critical > 0).length} categories with critical events
            </Badge>
            <Badge tone="neutral" dot>{formatNumber(total)} event records</Badge>
          </span>
        }
      />

      {error ? <div className="form-banner form-banner--error" role="alert">{error}</div> : null}
      {loading && !stats ? <p className="record-sub" role="status">Loading attack statistics…</p> : null}

      <div className="grid grid--2">
        <div className="card">
          <div className="card__body">
            <BarSeries
              data={series.slice(-14)}
              height={200}
              series={[
                { key: 'attacks', label: 'Recorded events', color: SERIES_COLORS.attacks },
                { key: 'blocked', label: 'Distinct blocked requests', color: SERIES_COLORS.blocked },
              ]}
            />
          </div>
        </div>
        <ChartCard title="Severity profile" subtitle="Persisted detection events in range">
          <SeverityStrip data={severity} />
        </ChartCard>
      </div>

      <div className="grid grid--3">
        {attacks.slice(0, 3).map((attack) => (
          <div key={attack.id} className="card">
            <div className="card__body stack stack--sm">
              <div className="inline" style={{ justifyContent: 'space-between' }}>
                <p className="section-title">{attack.short}</p>
                <SeverityBadge severity={attack.severity} />
              </div>
              <p style={{ fontSize: 15, fontWeight: 600 }}>{attack.name}</p>
              <p className="record-sub">
                {formatNumber(attack.occurrences)} events · {attack.critical} critical
              </p>
              <ProgressBar
                value={attacks[0]?.occurrences ? (attack.occurrences / attacks[0].occurrences) * 100 : 0}
                tone={attack.severity === 'Critical' ? 'red' : attack.severity === 'High' ? 'amber' : 'blue'}
                label={attack.name}
              />
              <p className="record-sub mono">{attack.topEndpoint}</p>
            </div>
          </div>
        ))}
      </div>

      <ChartCard flush title="Attack catalogue" subtitle="Detection categories present in backend events">
        <DataTable
          rows={attacks}
          columns={columns}
          pageSize={8}
          searchPlaceholder="Search attack category, MITRE technique or endpoint…"
          getSearchText={(row) =>
            [row.name, row.short, row.mitre, row.topEndpoint, row.description].join(' ').toLowerCase()
          }
          filters={[
            {
              key: 'severity',
              label: 'Typical severity',
              options: ['Critical', 'High', 'Medium', 'Low'].map((value) => ({ value, label: value })),
            },
          ]}
          emptyTitle="No attack events recorded"
          emptyText="The backend will show categories after it records security detections."
        />
      </ChartCard>

      <Modal
        open={Boolean(active)}
        onClose={() => setActive(null)}
        title={active?.name ?? 'Attack'}
        subtitle={active ? `MITRE ${active.mitre} · ${formatNumber(active.occurrences)} observed events` : undefined}
        footer={<Button onClick={() => setActive(null)}>Close</Button>}
      >
        {active ? (
          <>
            <div className="inline">
              <SeverityBadge severity={active.severity} />
              <Badge tone="neutral">{active.id.toUpperCase()}</Badge>
            </div>
            <p className="modal-copy">{active.description}</p>
            <div className="meta-list">
              <div className="meta-row"><span>Primary endpoint</span><span className="mono">{active.endpoint}</span></div>
              <div className="meta-row"><span>Most targeted</span><span className="mono">{active.topEndpoint}</span></div>
              <div className="meta-row">
                <span>Last observed</span>
                <span className="mono">{active.latest ? formatDateTime(active.latest) : '—'}</span>
              </div>
              <div className="meta-row"><span>Critical events</span><span className="mono">{active.critical}</span></div>
            </div>
            <div className="notice">{active.mitigation}</div>
            <div className="stack stack--sm">
              <p className="section-title">Severity breakdown</p>
              {active.severityCounts.map((item) => (
                <div key={item.severity} className="stack stack--sm" style={{ gap: 5 }}>
                  <div className="stat-line">
                    <span style={{ fontSize: 12 }}>{item.severity}</span>
                    <strong>{item.count}</strong>
                  </div>
                  <ProgressBar
                    value={active.occurrences ? (item.count / active.occurrences) * 100 : 0}
                    tone={item.severity === 'Critical' ? 'red' : item.severity === 'High' ? 'amber' : 'blue'}
                    label={`${active.name} ${item.severity}`}
                  />
                </div>
              ))}
            </div>
          </>
        ) : null}
      </Modal>
    </>
  );
}
