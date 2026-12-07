import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  Ban,
  ShieldAlert,
  ShieldCheck,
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
import { SeverityDonut, ThreatAreaChart } from '../components/ui/Viz';
import { COLORS, SEVERITY_COLORS, SERIES_COLORS } from '../lib/colors';

const KPI_ICONS = { requests: Activity, threats: ShieldAlert, blocked: Ban, active: ShieldAlert, health: ShieldCheck };
const KPI_TONES = { requests: 'blue', threats: 'red', blocked: 'teal', active: 'amber', health: 'teal' };

export default function Dashboard() {
  const { range, user, reviews, toggleReview, pushToast } = useApp();
  const navigate = useNavigate();
  const { data: stats, error, loading } = useApiResource(`/security/stats?range=${range}`);

  const kpis = stats
    ? [
        { id: 'requests', label: 'Total Requests', value: stats.total_requests_inspected },
        { id: 'threats', label: 'Threats Detected', value: stats.total_attacks_detected },
        { id: 'blocked', label: 'Blocked Requests', value: stats.total_blocked_requests },
        { id: 'active', label: 'Open Incidents', value: stats.total_open_incidents },
        { id: 'health', label: 'API / Database', value: 'Connected' },
      ]
    : [];
  const series = useMemo(
    () =>
      (stats?.daily_statistics ?? []).map((item) => ({
        label: item.date.slice(5),
        iso: `${item.date}T00:00:00Z`,
        blocked: item.blocked,
        detected: item.attacks,
      })),
    [stats],
  );
  const recent = stats?.recent_security_events ?? [];
  const severity = useMemo(() => {
    return Object.entries(stats?.severity_statistics ?? {}).map(([label, value]) => ({
      label,
      value,
      color: SEVERITY_COLORS[label],
    }));
  }, [stats]);

  const totalThreats = severity.reduce((sum, item) => sum + item.value, 0);
  const reviewedCount = Object.values(reviews).filter(Boolean).length;

  return (
    <>
      <PageHeader
        eyebrow="Workspace overview"
        title={`Good to see you, ${user?.name?.split(' ')[0] ?? 'analyst'}`}
        description="Request and threat metrics recorded by the Aegis security API."
        actions={
          <>
            <span className="inline muted" style={{ fontSize: 11.5 }}>
              {stats ? `Range ${stats.range}` : loading ? 'Loading security data' : 'Security data unavailable'}
            </span>
            <Button icon={ShieldCheck} onClick={() => navigate('/events')}>
              Review events
            </Button>
          </>
        }
      />

      {error ? <div className="form-banner form-banner--error" role="alert">{error}</div> : null}

      <div className="grid grid--kpis">
        {kpis.map((kpi) => (
          <StatCard
            key={kpi.id}
            icon={KPI_ICONS[kpi.id]}
            tone={KPI_TONES[kpi.id]}
            label={kpi.label}
            value={kpi.id === 'health' ? kpi.value : formatNumber(kpi.value)}
            footnote={kpi.id === 'health' ? 'Health check succeeded' : 'Selected date range'}
          />
        ))}
      </div>

      <div className="grid grid--2-1">
        <ChartCard
          title="Detections and blocks"
          subtitle="Daily counts from persisted security events"
          footer={`${formatNumber(totalThreats)} classified threats · ${reviewedCount} marked reviewed in this session`}
        >
          <ThreatAreaChart
            data={series}
            height={224}
            series={[
              { key: 'detected', label: 'Detected', color: SERIES_COLORS.attacks },
              { key: 'blocked', label: 'Blocked', color: SERIES_COLORS.blocked },
            ]}
          />
        </ChartCard>

        <ChartCard title="Severity distribution" subtitle="Based on recorded detection events">
          <SeverityDonut data={severity} height={190} />
          <div className="stat-line" style={{ marginTop: 10 }}>
            <span className="muted" style={{ fontSize: 12 }}>
              Critical events
            </span>
            <strong style={{ color: COLORS.red }}>
              {severity.find((item) => item.label === 'Critical')?.value ?? 0}
            </strong>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid--1-2">
        <ChartCard title="Protection posture" subtitle="Control coverage by domain">
          <div className="notice">
            Control-coverage telemetry is not currently collected by the backend.
          </div>
        </ChartCard>

        <ChartCard
          title="Recent security events"
          flush
          actions={
            <Button size="sm" variant="ghost" onClick={() => navigate('/events')}>
              View all <ArrowUpRight size={13} />
            </Button>
          }
        >
          <ul className="list-rows" style={{ padding: '0 18px' }}>
            {recent.map((event) => (
              <li key={event.id} className="list-row">
                <div className="list-row__main">
                  <p className="list-row__title">
                    {event.attackName} <span className="mono muted">· {event.id}</span>
                  </p>
                  <p className="list-row__sub">
                    {event.sourceIp} · {event.sourceCountry ?? 'Country not collected'} · {relativeTime(event.timestamp)}
                  </p>
                </div>
                <SeverityBadge severity={event.severity} />
                <StatusBadge status={event.status} />
                <Button
                  size="sm"
                  variant={reviews[event.id] ? 'ghost' : 'secondary'}
                  onClick={() => {
                    toggleReview(event.id, !reviews[event.id]);
                    pushToast(reviews[event.id] ? 'Event returned to queue.' : 'Event marked reviewed.', 'info');
                  }}
                >
                  {reviews[event.id] ? 'Reviewed' : 'Review'}
                </Button>
              </li>
            ))}
          </ul>
        </ChartCard>
      </div>

      <ChartCard
        title="Detection performance"
        subtitle="Model and control effectiveness"
        footer="Performance labels are unavailable until the backend records evaluation outcomes."
      >
        <div className="notice">No measured detection accuracy or latency data is available yet.</div>
      </ChartCard>
    </>
  );
}
