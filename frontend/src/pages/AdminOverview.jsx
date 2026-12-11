import { useMemo } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Ban,
  Crosshair,
  FileText,
  Globe2,
  LayoutDashboard,
  Radar,
  Settings,
  ShieldAlert,
  Siren,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useApiResource } from '../lib/useApiResource';
import { formatNumber, relativeTime } from '../lib/format';
import {
  Badge,
  Button,
  ChartCard,
  PageHeader,
  SeverityBadge,
  StatCard,
  StatusBadge,
} from '../components/ui/Primitives';
import { CategoryBarChart, SeverityDonut, ThreatAreaChart } from '../components/ui/Viz';
import WorldMap from '../components/ui/WorldMap';
import { SEVERITY_COLORS, SERIES_COLORS } from '../lib/colors';

const SUB_PAGES = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/events', label: 'Security events', icon: Siren },
  { to: '/admin/attacks', label: 'Detected attacks', icon: Crosshair },
  { to: '/admin/blocked', label: 'Blocked requests', icon: Ban },
  { to: '/admin/intelligence', label: 'Threat intelligence', icon: Globe2 },
  { to: '/admin/analytics', label: 'Analytics', icon: Radar },
  { to: '/admin/reports', label: 'Reports', icon: FileText },
  { to: '/admin/rules', label: 'Detection rules', icon: Settings },
  { to: '/admin/audit-logs', label: 'Audit logs', icon: FileText },
  { to: '/admin/settings', label: 'System settings', icon: Settings },
  { to: '/admin/users', label: 'User management', icon: Users },
];

const ATTACK_LABELS = {
  sql_injection: { name: 'SQL Injection', short: 'SQLi', mitre: 'T1190' },
  xss: { name: 'Cross-Site Scripting', short: 'XSS', mitre: 'T1059.007' },
  brute_force: { name: 'Brute Force', short: 'Brute force', mitre: 'T1110' },
  path_traversal: { name: 'Path Traversal', short: 'Traversal', mitre: 'T1083' },
  abnormal_request_rate: { name: 'Abnormal Request Rate', short: 'Rate anomaly', mitre: 'T1498' },
  command_injection: { name: 'Command Injection', short: 'Command injection', mitre: 'T1059' },
};

const KPI_ICONS = { requests: Activity, threats: ShieldAlert, blocked: Ban, incidents: Siren, users: Users, critical: ShieldAlert, active: Users };
const KPI_TONES = { requests: 'blue', threats: 'red', blocked: 'teal', incidents: 'amber', users: 'blue', critical: 'red', active: 'teal' };

export default function AdminOverview() {
  const { range, user } = useApp();
  const navigate = useNavigate();
  const { data: stats, error: statsError, loading: statsLoading } =
    useApiResource(`/security/stats?range=${range}`);
  const { data: eventResult, error: eventsError } =
    useApiResource(`/security/events?range=${range}&limit=500`);
  const { data: accountResult, error: accountsError } =
    useApiResource('/admin/users?limit=100');
  const { data: ruleResult, error: rulesError } = useApiResource('/admin/detection-rules');
  const { data: activityResult, error: activityError } = useApiResource('/admin/audit-logs?limit=5');

  const attackSeries = useMemo(
    () =>
      (stats?.daily_statistics ?? []).map((item) => ({
        label: item.date.slice(5),
        iso: `${item.date}T00:00:00Z`,
        attacks: item.attacks,
        detected: item.attacks,
        blocked: item.blocked,
        requests: item.requests,
      })),
    [stats],
  );
  const categories = useMemo(
    () =>
      Object.entries(stats?.attack_details ?? {})
        .filter(([, details]) => details.occurrences > 0)
        .map(([id, details]) => {
          const label = ATTACK_LABELS[id] ?? { name: id.replaceAll('_', ' '), short: id, mitre: 'N/A' };
          const severities = Object.entries(details.severity_counts ?? {});
          const severity = severities.sort((left, right) => right[1] - left[1])[0]?.[0] ?? 'Low';
          return {
            id,
            name: label.name,
            short: label.short,
            mitre: label.mitre,
            count: details.occurrences,
            blocked: details.blocked_count,
            severity,
          };
        }),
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
  const events = eventResult?.events ?? [];
  const accounts = accountResult?.users ?? [];
  const error = statsError || eventsError || accountsError || rulesError || activityError;
  const openEvents = events.filter((event) => event.status === 'Detected' || event.status === 'Investigating');
  const criticalOpen = openEvents.filter((event) => event.severity === 'Critical');
  const totalRequests = stats?.total_requests_inspected ?? 0;
  const totalBlocked = stats?.total_blocked_requests ?? 0;
  const blockRate = totalRequests ? (totalBlocked / totalRequests) * 100 : 0;
  const kpis = stats
    ? [
        { id: 'requests', label: 'Total Requests', value: stats.total_requests_inspected },
        { id: 'threats', label: 'Threats Detected', value: stats.total_attacks_detected },
        { id: 'blocked', label: 'Blocked Requests', value: stats.total_blocked_requests },
        { id: 'incidents', label: 'Open Incidents', value: stats.total_open_incidents },
        { id: 'critical', label: 'Critical Alerts', value: stats.severity_statistics?.Critical ?? 0 },
        { id: 'users', label: 'Registered Users', value: accountResult?.total ?? 0 },
        { id: 'active', label: 'Active Users', value: accountResult?.active_count ?? 0 },
      ]
    : [];
  const origins = [];

  return (
    <>
      <PageHeader
        eyebrow="Administrator · Operations"
        title="Operations overview"
        description={`Organisation-wide monitoring for ${user?.name ?? 'the security team'} from persisted API data.`}
        actions={
          <>
            <span className="inline muted" style={{ fontSize: 11.5 }}>
              {stats ? `Range ${stats.range}` : statsLoading ? 'Loading security data' : 'Security data unavailable'}
            </span>
            <Button variant="primary" icon={Siren} onClick={() => navigate('/admin/events')}>
              Open event queue
            </Button>
          </>
        }
      />

      {error ? <div className="form-banner form-banner--error" role="alert">{error}</div> : null}

      <nav className="inline" aria-label="Administrator sections" style={{ gap: 4, flexWrap: 'wrap' }}>
        {SUB_PAGES.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `btn btn--sm ${isActive ? 'btn--primary' : 'btn--ghost'}`}
          >
            <Icon size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="grid grid--kpis">
        {kpis.map((kpi) => (
          <StatCard
            key={kpi.id}
            icon={KPI_ICONS[kpi.id]}
            tone={KPI_TONES[kpi.id]}
            label={kpi.label}
            value={formatNumber(kpi.value)}
            footnote="Selected date range"
          />
        ))}
      </div>

      <div className="grid grid--2-1">
        <ChartCard
          title="Attack and containment volume"
          subtitle="Recorded security events and distinct blocked requests"
          footer={`Block rate ${blockRate.toFixed(2)}% · ${formatNumber(totalBlocked)} requests stopped`}
        >
          <ThreatAreaChart
            data={attackSeries}
            height={230}
            series={[
              { key: 'detected', label: 'Recorded detections', color: SERIES_COLORS.attacks },
              { key: 'blocked', label: 'Blocked requests', color: SERIES_COLORS.blocked },
            ]}
          />
        </ChartCard>

        <ChartCard title="Threat distribution" subtitle="Recorded events by severity">
          <SeverityDonut data={severity} height={186} />
          <div className="stack stack--sm" style={{ marginTop: 10 }}>
            <div className="stat-line">
              <span className="muted" style={{ fontSize: 12 }}>Critical open in latest loaded events</span>
              <Badge tone="critical" dot>{criticalOpen.length}</Badge>
            </div>
            <div className="stat-line">
              <span className="muted" style={{ fontSize: 12 }}>Events in selected range</span>
              <strong>{formatNumber(stats?.total_attacks_detected ?? 0)}</strong>
            </div>
          </div>
        </ChartCard>
      </div>

      <ChartCard
        title="Global threat distribution"
        subtitle="Geographic origins are not resolved by the current API"
        actions={
          <Button size="sm" variant="ghost" onClick={() => navigate('/admin/analytics')}>
            Open analytics
          </Button>
        }
      >
        <WorldMap origins={origins} />
        <div className="notice" style={{ marginTop: 12 }}>
          Source country data is not collected, so the map is intentionally left unpopulated.
        </div>
      </ChartCard>

      <div className="grid grid--2">
        <ChartCard
          title="Detection engine status"
          subtitle="Live rule configuration applied by backend request inspection"
          actions={<Button size="sm" variant="ghost" onClick={() => navigate('/admin/rules')}>Manage rules</Button>}
        >
          <div className="meta-list">
            <div className="meta-row">
              <span>Enabled rules</span>
              <strong>{ruleResult?.rules?.filter((rule) => rule.enabled).length ?? '—'} / {ruleResult?.rules?.length ?? '—'}</strong>
            </div>
            <div className="meta-row">
              <span>Disabled rules</span>
              <strong>{ruleResult?.rules?.filter((rule) => !rule.enabled).map((rule) => rule.name).join(', ') || 'None'}</strong>
            </div>
          </div>
        </ChartCard>

        <ChartCard title="Attack category distribution" subtitle="Counts from persisted detection events">
          <CategoryBarChart
            data={categories.map((category) => ({
              label: category.short,
              detected: category.count,
              blocked: category.blocked,
            }))}
            height={212}
            series={[
              { key: 'detected', label: 'Detected', color: SERIES_COLORS.attacks },
              { key: 'blocked', label: 'Blocked', color: SERIES_COLORS.blocked },
            ]}
          />
        </ChartCard>
      </div>

      <ChartCard
        title="Recent security event queue"
        subtitle="Latest persisted detections and containment decisions"
        flush
        actions={<Button size="sm" onClick={() => navigate('/admin/events')}>Full queue</Button>}
      >
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Event</th>
                <th scope="col">Attack</th>
                <th scope="col">Source</th>
                <th scope="col">Endpoint</th>
                <th scope="col">Severity</th>
                <th scope="col">Status</th>
                <th scope="col">Action</th>
                <th scope="col" className="align-right">Detected</th>
              </tr>
            </thead>
            <tbody>
              {events.slice(0, 7).map((event) => (
                <tr
                  key={event.id}
                  className="row--interactive"
                  onClick={() => navigate('/admin/events', { state: { search: event.id } })}
                >
                  <td className="mono" style={{ color: 'var(--text)' }}>{event.id}</td>
                  <td>{event.attackName}</td>
                  <td>
                    <div className="cell-stack">
                      <span className="mono" style={{ color: 'var(--text)' }}>{event.sourceIp}</span>
                      <span className="record-sub">{event.sourceCountry ?? 'Country not collected'}</span>
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 11.5 }}>{event.endpoint}</td>
                  <td><SeverityBadge severity={event.severity} /></td>
                  <td><StatusBadge status={event.status} /></td>
                  <td className="record-sub" style={{ whiteSpace: 'nowrap' }}>{event.action}</td>
                  <td className="align-right muted" style={{ fontSize: 11.5 }}>{relativeTime(event.timestamp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!events.length && !eventsError ? (
            <p className="record-sub" style={{ padding: 18 }}>No security events have been recorded in this range.</p>
          ) : null}
        </div>
      </ChartCard>

      <ChartCard
        title="Recent administrative activity"
        subtitle="Audited system, user, detection and response changes"
        actions={<Button size="sm" variant="ghost" onClick={() => navigate('/admin/audit-logs')}>View audit logs</Button>}
      >
        {(activityResult?.audit_logs ?? []).length ? (
          <div className="list-rows">
            {activityResult.audit_logs.map((entry) => (
              <div key={entry.id} className="list-row">
                <div className="list-row__main">
                  <p className="list-row__title">{entry.action}</p>
                  <p className="list-row__sub">Actor {entry.actorId}{entry.targetUserId ? ` · target ${entry.targetUserId}` : ''}</p>
                </div>
                <span className="record-sub">{relativeTime(entry.timestamp)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="record-sub">No administrative actions have been recorded.</p>
        )}
      </ChartCard>

      <div className="grid grid--3">
        <ChartCard title="Detection performance" subtitle="Measured evaluation outcomes">
          <div className="notice">Accuracy and latency metrics are unavailable until evaluation outcomes are stored.</div>
        </ChartCard>

        <ChartCard title="Collection summary" subtitle="Persisted data in this range">
          <div className="meta-list">
            <div className="meta-row"><span>Requests inspected</span><strong>{formatNumber(totalRequests)}</strong></div>
            <div className="meta-row"><span>Threat events</span><strong>{formatNumber(stats?.total_attacks_detected ?? 0)}</strong></div>
            <div className="meta-row"><span>Blocked requests</span><strong>{formatNumber(totalBlocked)}</strong></div>
            <div className="meta-row"><span>Attack categories</span><strong>{categories.length}</strong></div>
          </div>
        </ChartCard>

        <ChartCard title="User accounts" subtitle="Active accounts in this workspace">
          <div className="list-rows">
            {accounts.slice(0, 5).map((account) => (
              <div key={account.id} className="list-row">
                <div className="list-row__main">
                  <p className="list-row__title">{account.name}</p>
                  <p className="list-row__sub">{account.email} · {account.role}</p>
                </div>
                <Badge tone={account.active ? 'teal' : 'neutral'}>{account.active ? 'Active' : 'Disabled'}</Badge>
              </div>
            ))}
            {!accounts.length && !accountsError ? <p className="record-sub">No accounts found.</p> : null}
          </div>
          <Button size="sm" variant="ghost" onClick={() => navigate('/admin/users')} style={{ marginTop: 12 }}>
            Manage accounts
          </Button>
        </ChartCard>
      </div>
    </>
  );
}
