import { useMemo, useState } from 'react';
import { CalendarClock, Check, Download, FileText } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { useApiResource } from '../lib/useApiResource';
import { RANGES, RANGE_MAP, REPORT_CATALOG } from '../data/mock';
import { downloadCsv } from '../lib/csv';
import { formatDate, formatNumber } from '../lib/format';
import { Badge, Button, ChartCard, PageHeader, SelectField } from '../components/ui/Primitives';

const ATTACK_LABELS = {
  sql_injection: 'SQL Injection',
  xss: 'Cross-Site Scripting',
  brute_force: 'Brute Force',
  path_traversal: 'Path Traversal',
  abnormal_request_rate: 'Abnormal Request Rate',
  command_injection: 'Command Injection',
};

const REPORT_SECTIONS = {
  overview: ['Requests inspected', 'Threat events', 'Blocked requests', 'Open incidents', 'Severity mix'],
  attacks: ['Attack categories', 'Occurrences by severity', 'Most affected endpoints', 'Latest occurrence'],
  blocked: ['Blocked event records', 'Blocking reasons', 'Source addresses'],
  performance: ['Request and threat totals', 'Detection evaluation metrics unavailable'],
};

export default function Reports() {
  const { range, pushToast, isAdmin } = useApp();
  const [selectedId, setSelectedId] = useState(REPORT_CATALOG[0].id);
  const [reportRange, setReportRange] = useState(range);
  const [lastExport, setLastExport] = useState(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const { data: stats, error: statsError, loading } =
    useApiResource(`/security/stats?range=${reportRange}`);
  const { data: blockedResult, error: blockedError } =
    useApiResource(`/security/events?range=${reportRange}&action=blocked&limit=500`);
  const {
    data: savedResult,
    error: savedError,
    reload: reloadSaved,
  } = useApiResource('/reports?limit=100');

  const selected = REPORT_CATALOG.find((report) => report.id === selectedId) ?? REPORT_CATALOG[0];
  const blockedRows = blockedResult?.events ?? [];
  const attackRows = Object.entries(stats?.attack_details ?? {})
    .filter(([, details]) => details.occurrences > 0)
    .map(([id, details]) => ({
      id,
      name: ATTACK_LABELS[id] ?? id.replaceAll('_', ' '),
      mitre: { sql_injection: 'T1190', xss: 'T1059.007', brute_force: 'T1110', path_traversal: 'T1083' }[id] ?? 'N/A',
      occurrences: details.occurrences,
      critical: details.severity_counts?.Critical ?? 0,
      high: details.severity_counts?.High ?? 0,
      medium: details.severity_counts?.Medium ?? 0,
      low: details.severity_counts?.Low ?? 0,
      topEndpoint: details.top_endpoint ?? '—',
      latest: details.latest,
    }));
  const severity = stats?.severity_statistics ?? {};

  const preview = useMemo(() => {
    if (selected.id === 'overview') {
      return [
        { metric: 'Requests inspected', value: formatNumber(stats?.total_requests_inspected ?? 0) },
        { metric: 'Threat events', value: formatNumber(stats?.total_attacks_detected ?? 0) },
        { metric: 'Blocked requests', value: formatNumber(stats?.total_blocked_requests ?? 0) },
        { metric: 'Open incidents', value: formatNumber(stats?.total_open_incidents ?? 0) },
      ].concat(Object.entries(severity).map(([label, count]) => ({
        metric: `${label} threats`,
        value: formatNumber(count),
      })));
    }
    if (selected.id === 'attacks') {
      return attackRows.map((attack) => ({
        metric: attack.name,
        value: `${formatNumber(attack.occurrences)} event records`,
      }));
    }
    if (selected.id === 'blocked') {
      return [
        { metric: 'Total blocked requests', value: formatNumber(stats?.total_blocked_requests ?? 0) },
        { metric: 'Loaded event records', value: formatNumber(blockedRows.length) },
        { metric: 'Critical signatures in loaded events', value: formatNumber(blockedRows.filter((row) => row.severity === 'Critical').length) },
        { metric: 'Distinct addresses in loaded events', value: formatNumber(new Set(blockedRows.map((row) => row.sourceIp)).size) },
      ];
    }
    return [
      { metric: 'Requests inspected', value: formatNumber(stats?.total_requests_inspected ?? 0) },
      { metric: 'Threat events', value: formatNumber(stats?.total_attacks_detected ?? 0) },
      { metric: 'Blocked requests', value: formatNumber(stats?.total_blocked_requests ?? 0) },
      { metric: 'Detection accuracy', value: 'Not measured by the API' },
    ];
  }, [selected, stats, severity, attackRows, blockedRows]);

  const exportReport = () => {
    if (loading || statsError || blockedError || !stats || !blockedResult) return;
    const date = new Date().toISOString().slice(0, 10);
    const filename = `aegis-${selected.id}-report-${reportRange}-${date}`;

    if (selected.id === 'attacks') {
      downloadCsv(filename, [
        { key: 'name', label: 'Attack category' },
        { key: 'mitre', label: 'MITRE' },
        { key: 'occurrences', label: 'Occurrences' },
        { key: 'critical', label: 'Critical' },
        { key: 'high', label: 'High' },
        { key: 'medium', label: 'Medium' },
        { key: 'low', label: 'Low' },
        { key: 'topEndpoint', label: 'Most affected endpoint' },
        { key: 'latest', label: 'Latest occurrence' },
      ], attackRows);
    } else if (selected.id === 'blocked') {
      downloadCsv(filename, [
        { key: 'id', label: 'Event ID' },
        { key: 'timestamp', label: 'Blocked at' },
        { key: 'sourceIp', label: 'Source IP' },
        { key: 'endpoint', label: 'Endpoint' },
        { key: 'attackName', label: 'Attack category' },
        { key: 'reason', label: 'Blocking reason' },
        { key: 'severity', label: 'Severity' },
      ], blockedRows);
    } else if (selected.id === 'performance') {
      downloadCsv(filename, [
        { key: 'metric', label: 'Metric' },
        { key: 'value', label: 'Value' },
      ], [
        { metric: 'Requests inspected', value: stats.total_requests_inspected },
        { metric: 'Threat events', value: stats.total_attacks_detected },
        { metric: 'Blocked requests', value: stats.total_blocked_requests },
        { metric: 'Detection accuracy', value: 'Not measured by the API' },
      ]);
    } else {
      downloadCsv(filename, [
        { key: 'metric', label: 'Metric' },
        { key: 'value', label: 'Value' },
      ], preview);
    }
    setLastExport(new Date());
    pushToast(`“${selected.name}” exported as CSV.`);
  };

  const saveReport = async () => {
    setSaveBusy(true);
    setSaveError('');
    try {
      await apiRequest('/reports', {
        method: 'POST',
        body: { type: selected.id, range: reportRange },
      });
      reloadSaved();
      pushToast(`“${selected.name}” snapshot saved.`);
    } catch (error) {
      setSaveError(error.message);
    } finally {
      setSaveBusy(false);
    }
  };

  const removeSavedReport = async (report) => {
    try {
      await apiRequest(`/reports/${report.id}`, { method: 'DELETE' });
      reloadSaved();
      pushToast('Saved report deleted.');
    } catch (error) {
      setSaveError(error.message);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow={isAdmin ? 'Administrator · Reporting' : 'Operations'}
        title="Reports"
        description={`${isAdmin ? 'Organisation-wide ' : ''}export summaries derived from persisted security events and request metrics.`}
        actions={
          <div className="inline">
            <Button icon={FileText} onClick={saveReport} disabled={saveBusy || loading || Boolean(statsError || blockedError)}>
              {saveBusy ? 'Saving…' : 'Save snapshot'}
            </Button>
            <Button variant="primary" icon={Download} onClick={exportReport} disabled={loading || Boolean(statsError || blockedError)}>
              Export report
            </Button>
          </div>
        }
      />

      {statsError || blockedError || saveError || savedError ? (
        <div className="form-banner form-banner--error" role="alert">{saveError || statsError || blockedError || savedError}</div>
      ) : null}
      {loading && !stats ? <p className="record-sub" role="status">Loading report data…</p> : null}

      <div className="grid grid--1-2">
        <ChartCard title="Report library" subtitle="Select a report to inspect and export" flush className="card--start">
          <ul className="list-rows" style={{ padding: '0 10px' }}>
            {REPORT_CATALOG.map((report) => (
              <li key={report.id} className="list-row" style={{ padding: '12px 8px' }}>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setSelectedId(report.id)}
                  style={{ textAlign: 'left', flex: 1, color: report.id === selected.id ? 'var(--text)' : 'var(--text-2)' }}
                  aria-pressed={report.id === selected.id}
                >
                  <span className="inline" style={{ gap: 8 }}>
                    <FileText size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span style={{ fontWeight: report.id === selected.id ? 550 : 400 }}>{report.name}</span>
                  </span>
                </button>
                {report.id === selected.id ? <Check size={14} style={{ color: 'var(--teal)' }} aria-hidden="true" /> : null}
              </li>
            ))}
          </ul>
        </ChartCard>

        <div className="stack">
          <ChartCard
            title={selected.name}
            subtitle={selected.id === 'blocked' ? 'Blocked event records from the current API page, with backend totals shown separately.' : selected.description}
            actions={<Badge tone="teal">CSV</Badge>}
          >
            <div className="grid grid--2">
              <SelectField
                label="Report range"
                value={reportRange}
                onChange={(event) => setReportRange(event.target.value)}
                options={RANGES.map((item) => ({ value: item.id, label: item.label }))}
              />
              <div className="stack stack--sm" style={{ gap: 6 }}>
                <span className="field__label">Schedule</span>
                <span className="inline record-sub" style={{ gap: 6 }}>
                  <CalendarClock size={13} aria-hidden="true" />
                  Not configured
                </span>
                <span className="record-sub">Scheduled delivery is not available.</span>
              </div>
            </div>

            <div className="stack stack--sm" style={{ marginTop: 16 }}>
              <p className="section-title">Included sections</p>
              <div className="tag-row">
                {(REPORT_SECTIONS[selected.id] ?? []).map((item) => <Badge key={item} tone="neutral">{item}</Badge>)}
              </div>
            </div>

            <div className="stack stack--sm" style={{ marginTop: 16 }}>
              <p className="section-title">Report preview · {RANGE_MAP[reportRange]?.label}</p>
              <div className="meta-list">
                {preview.map((row) => (
                  <div key={row.metric} className="meta-row">
                    <span>{row.metric}</span>
                    <span className="mono">{row.value}</span>
                  </div>
                ))}
                {!preview.length ? <p className="record-sub">No records are available in this range.</p> : null}
              </div>
            </div>
            {selected.id === 'blocked' && (blockedResult?.total ?? 0) > blockedRows.length ? (
              <div className="notice" style={{ marginTop: 12 }}>
                Showing and exporting the latest {blockedRows.length} of {blockedResult.total} blocked event records; the current report export is limited to one API page.
              </div>
            ) : null}

            <div style={{ marginTop: 16 }}>
              <Button variant="ghost" onClick={() => pushToast('Email delivery is not configured for this project.', 'info')}>
                Email summary
              </Button>
            </div>
          </ChartCard>

          <ChartCard title="Reporting coverage" subtitle="Data available from the backend">
            <div className="grid grid--3">
              <div className="stack stack--sm">
                <p className="section-title">Threat events</p>
                <p style={{ fontSize: 20, fontWeight: 600 }}>{formatNumber(stats?.total_attacks_detected ?? 0)}</p>
                <p className="record-sub">Persisted events for the selected range.</p>
              </div>
              <div className="stack stack--sm">
                <p className="section-title">Retention window</p>
                <p style={{ fontSize: 20, fontWeight: 600 }}>Not configured</p>
                <p className="record-sub">No retention policy is exposed by the API.</p>
              </div>
              <div className="stack stack--sm">
                <p className="section-title">Last export</p>
                <p style={{ fontSize: 20, fontWeight: 600 }}>{lastExport ? formatDate(lastExport) : 'None this session'}</p>
                <p className="record-sub">Exported locally from fetched API data.</p>
              </div>
            </div>
          </ChartCard>
        </div>
      </div>

      <ChartCard title={isAdmin ? 'Saved team reports' : 'My saved reports'} subtitle="Snapshots are persisted by the API and include database-derived metrics">
        <div className="list-rows">
          {(savedResult?.reports ?? []).map((report) => (
            <div key={report.id} className="list-row">
              <div className="list-row__main">
                <p className="list-row__title">{report.name}</p>
                <p className="list-row__sub">{report.type} · {report.range} · created {formatDate(report.createdAt)}</p>
                <p className="list-row__sub">
                  {formatNumber(report.snapshot.totalRequestsInspected)} inspected · {formatNumber(report.snapshot.totalAttackEvents)} events · {formatNumber(report.snapshot.totalBlockedRequests)} blocked
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => removeSavedReport(report)}>Delete</Button>
            </div>
          ))}
          {!savedResult?.reports?.length ? <p className="record-sub">No saved reports yet. Save a snapshot to create one.</p> : null}
        </div>
      </ChartCard>
    </>
  );
}
