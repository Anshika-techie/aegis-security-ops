import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { useApiResource } from '../lib/useApiResource';
import { formatCompact, formatNumber } from '../lib/format';
import { Badge, ChartCard, PageHeader, ProgressBar } from '../components/ui/Primitives';
import { HBarList } from '../components/ui/Charts';
import { SeverityDonut, ThreatAreaChart } from '../components/ui/Viz';
import { SEVERITY_COLORS, SERIES_COLORS } from '../lib/colors';

const ATTACK_LABELS = {
  sql_injection: 'SQL Injection',
  xss: 'Cross-Site Scripting',
  brute_force: 'Brute Force',
  path_traversal: 'Path Traversal',
  abnormal_request_rate: 'Abnormal Request Rate',
  command_injection: 'Command Injection',
};

export default function Analytics() {
  const { range, isAdmin } = useApp();
  const { data: stats, error, loading } = useApiResource(`/security/stats?range=${range}`);

  const traffic = useMemo(
    () =>
      (stats?.daily_statistics ?? []).map((item) => ({
        ...item,
        label: item.date.slice(5),
        threats: item.attacks,
        allowed: Math.max(item.requests - item.blocked, 0),
      })),
    [stats],
  );
  const categories = useMemo(
    () =>
      Object.entries(stats?.attack_details ?? {})
        .filter(([, details]) => details.occurrences > 0)
        .map(([id, details]) => ({
          id,
          name: ATTACK_LABELS[id] ?? id.replaceAll('_', ' '),
          count: details.occurrences,
          blocked: details.blocked_count,
          severity: Object.entries(details.severity_counts ?? {}).sort((left, right) => right[1] - left[1])[0]?.[0] ?? 'Low',
        })),
    [stats],
  );
  const severity = useMemo(
    () =>
      Object.entries(stats?.severity_statistics ?? {}).map(([label, value]) => ({
        label,
        value,
        color: SEVERITY_COLORS[label],
      })),
    [stats],
  );

  const totalRequests = stats?.total_requests_inspected ?? 0;
  const totalBlocked = stats?.total_blocked_requests ?? 0;
  const totalThreats = stats?.total_attacks_detected ?? 0;
  const blockRate = totalRequests ? (totalBlocked / totalRequests) * 100 : 0;
  const threatRate = totalRequests ? (totalThreats / totalRequests) * 100 : 0;
  const allowedRequests = Math.max(totalRequests - totalBlocked, 0);

  return (
    <>
      <PageHeader
        eyebrow={isAdmin ? 'Administrator · Analytics' : 'Intelligence'}
        title="Attack analytics"
        description={`${isAdmin ? 'Organisation-wide ' : ''}request totals and detection breakdowns calculated from persisted API records.`}
        actions={
          <span className="inline">
            <Badge tone="blue" dot>Block rate {blockRate.toFixed(2)}%</Badge>
            <Badge tone="teal" dot>{formatCompact(totalRequests)} requests</Badge>
          </span>
        }
      />

      {error ? <div className="form-banner form-banner--error" role="alert">{error}</div> : null}
      {loading && !stats ? <p className="record-sub" role="status">Loading analytics…</p> : null}

      <div className="grid grid--kpis">
        <div className="card">
          <div className="card__body stack stack--sm">
            <p className="section-title">Detection accuracy</p>
            <p style={{ fontSize: 22, fontWeight: 600, color: 'var(--teal)' }}>—</p>
            <p className="record-sub">Not measured by the current API.</p>
          </div>
        </div>
        <div className="card">
          <div className="card__body stack stack--sm">
            <p className="section-title">False-positive rate</p>
            <p style={{ fontSize: 22, fontWeight: 600, color: 'var(--amber)' }}>—</p>
            <p className="record-sub">No analyst adjudication data is stored.</p>
          </div>
        </div>
        <div className="card">
          <div className="card__body stack stack--sm">
            <p className="section-title">False-negative rate</p>
            <p style={{ fontSize: 22, fontWeight: 600, color: 'var(--red)' }}>—</p>
            <p className="record-sub">No missed-detection data is stored.</p>
          </div>
        </div>
        <div className="card">
          <div className="card__body stack stack--sm">
            <p className="section-title">Detection latency</p>
            <p style={{ fontSize: 22, fontWeight: 600 }}>—</p>
            <p className="record-sub">Request processing latency is not measured.</p>
          </div>
        </div>
      </div>

      <div className="grid grid--2-1">
        <ChartCard
          title="Traffic versus threats"
          subtitle="Inspected requests against recorded detections"
          footer={`${formatCompact(totalThreats)} detection records from ${formatCompact(totalRequests)} inspected requests (${threatRate.toFixed(2)}%)`}
        >
          <ThreatAreaChart
            data={traffic}
            height={230}
            series={[
              { key: 'requests', label: 'Inspected requests', color: 'rgba(113, 153, 199, 0.55)', fillOpacity: 0.04, axis: 'right' },
              { key: 'threats', label: 'Detection records', color: SERIES_COLORS.detected },
              { key: 'blocked', label: 'Blocked requests', color: SERIES_COLORS.blocked },
            ]}
          />
        </ChartCard>

        <ChartCard title="Severity distribution" subtitle="Persisted detection events in range">
          <SeverityDonut data={severity} height={188} />
          <div className="meta-list">
            {severity.map((item) => (
              <div key={item.label} className="meta-row">
                <span>{item.label}</span>
                <strong>{formatNumber(item.value)}</strong>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>

      <ChartCard
        title="Blocked versus inspected requests"
        subtitle="Counts exclude health checks, CORS preflights, and dashboard polling"
        footer={`${formatCompact(allowedRequests)} inspected and not blocked · ${formatCompact(totalBlocked)} blocked`}
      >
        <ThreatAreaChart
          data={traffic}
          height={210}
          series={[
            { key: 'allowed', label: 'Inspected, not blocked', color: 'rgba(85, 185, 166, 0.55)', fillOpacity: 0.04, axis: 'right' },
            { key: 'blocked', label: 'Blocked requests', color: SERIES_COLORS.detected },
          ]}
        />
      </ChartCard>

      <div className="grid grid--2">
        <ChartCard title="Detections by attack family" subtitle="Counts from backend event records">
          <HBarList
            suffix=" events"
            items={categories.map((category, index) => ({
              label: category.name,
              value: category.count,
              tone: index === 0 ? 'red' : index < 3 ? 'amber' : 'blue',
            }))}
          />
        </ChartCard>

        <ChartCard title="Blocked by attack family" subtitle="Blocked event records per category">
          <div className="stack" style={{ gap: 14 }}>
            {categories.map((category) => (
              <div key={category.id} className="stack stack--sm" style={{ gap: 5 }}>
                <div className="stat-line">
                  <span style={{ fontSize: 12 }}>{category.name}</span>
                  <strong>
                    {formatNumber(category.blocked)}{' '}
                    <span className="muted" style={{ fontWeight: 400 }}>/ {formatNumber(category.count)}</span>
                  </strong>
                </div>
                <ProgressBar
                  value={category.count ? (category.blocked / category.count) * 100 : 0}
                  tone={category.severity === 'Critical' ? 'red' : 'teal'}
                  label={`${category.name} blocked`}
                />
              </div>
            ))}
            {!categories.length ? <p className="record-sub">No attack categories are present in this range.</p> : null}
          </div>
        </ChartCard>
      </div>

      <div className="grid grid--2-1">
        <ChartCard title="Geographic origin" subtitle="The current API does not collect source-country data">
          <div className="notice">No geolocation data is stored, so country analytics cannot be calculated.</div>
        </ChartCard>

        <ChartCard title="Collection summary" subtitle="Persisted data in this window">
          <div className="meta-list">
            <div className="meta-row"><span>Requests inspected</span><span className="mono">{formatNumber(totalRequests)}</span></div>
            <div className="meta-row"><span>Threat records</span><span className="mono">{formatNumber(totalThreats)}</span></div>
            <div className="meta-row"><span>Requests blocked</span><span className="mono">{formatNumber(totalBlocked)}</span></div>
            <div className="meta-row"><span>Attack families seen</span><span className="mono">{categories.filter((item) => item.count > 0).length}</span></div>
            <div className="meta-row"><span>Detection accuracy</span><span className="mono">Not measured</span></div>
          </div>
        </ChartCard>
      </div>
    </>
  );
}
