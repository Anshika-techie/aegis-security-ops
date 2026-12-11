import { useMemo, useState } from 'react';
import { Ban, Download, Eye } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { RANGE_MAP } from '../data/mock';
import { useApiResource } from '../lib/useApiResource';
import { downloadCsv } from '../lib/csv';
import { formatDateTime, formatNumber } from '../lib/format';
import {
  Badge,
  Button,
  ChartCard,
  PageHeader,
  SeverityBadge,
} from '../components/ui/Primitives';
import { HBarList } from '../components/ui/Charts';
import DataTable from '../components/ui/DataTable';
import { Modal } from '../components/ui/Overlays';
import { ThreatAreaChart } from '../components/ui/Viz';
import { SERIES_COLORS } from '../lib/colors';
import { apiRequest } from '../lib/api';

export default function Blocked() {
  const { range, pushToast, isAdmin } = useApp();
  const [selected, setSelected] = useState(null);
  const [reviewed, setReviewed] = useState({});
  const [ipAddress, setIpAddress] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [blockDuration, setBlockDuration] = useState('60');
  const [blockError, setBlockError] = useState('');
  const [blockBusy, setBlockBusy] = useState(false);
  const { data: eventResult, error: eventsError, loading } =
    useApiResource(`/security/events?range=${range}&action=blocked&limit=500`);
  const { data: stats, error: statsError } = useApiResource(`/security/stats?range=${range}`);
  const {
    data: blockResult,
    error: blockListError,
    reload: reloadBlocks,
  } = useApiResource(isAdmin ? '/admin/blocked-ips' : '/security/events?range=24h&action=blocked&limit=1');
  const rows = useMemo(
    () =>
      (eventResult?.events ?? []).map((event) => ({
        ...event,
        country: event.sourceCountry ?? 'Country not collected',
        layer: event.layer ?? 'Not recorded',
      })),
    [eventResult],
  );
  const traffic = useMemo(
    () =>
      (stats?.daily_statistics ?? []).map((item) => ({
        ...item,
        label: item.date.slice(5),
        threats: item.attacks,
      })),
    [stats],
  );

  const byLayer = useMemo(() => {
    const counts = {};
    rows.forEach((row) => {
      counts[row.layer] = (counts[row.layer] ?? 0) + 1;
    });
    return Object.entries(counts)
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
  }, [rows]);

  const byReason = useMemo(() => {
    const counts = {};
    rows.forEach((row) => {
      counts[row.reason] = (counts[row.reason] ?? 0) + 1;
    });
    return Object.entries(counts)
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
  }, [rows]);
  const totalBlocked = stats?.total_blocked_requests ?? rows.length;

  const createIpBlock = async (event) => {
    event.preventDefault();
    setBlockError('');
    setBlockBusy(true);
    try {
      await apiRequest('/admin/blocked-ips', {
        method: 'POST',
        body: { ipAddress, reason: blockReason, durationMinutes: Number(blockDuration) },
      });
      setIpAddress('');
      setBlockReason('');
      reloadBlocks();
      pushToast('IP block is active in the request middleware.');
    } catch (error) {
      setBlockError(error.message);
    } finally {
      setBlockBusy(false);
    }
  };

  const removeIpBlock = async (address) => {
    try {
      await apiRequest(`/admin/blocked-ips/${encodeURIComponent(address)}`, { method: 'DELETE' });
      reloadBlocks();
      pushToast(`Removed the block for ${address}.`);
    } catch (error) {
      setBlockError(error.message);
    }
  };

  const columns = [
    {
      key: 'id',
      header: 'Request',
      render: (row) => <span className="mono" style={{ color: 'var(--text)' }}>{row.id}</span>,
    },
    {
      key: 'sourceIp',
      header: 'Source',
      render: (row) => (
        <div className="cell-stack">
          <span className="mono" style={{ color: 'var(--text)' }}>{row.sourceIp}</span>
          <span className="record-sub">{row.country}</span>
        </div>
      ),
    },
    {
      key: 'endpoint',
      header: 'Endpoint',
      render: (row) => <span className="mono" style={{ fontSize: 11.5 }}>{row.endpoint}</span>,
    },
    { key: 'attackName', header: 'Signature' },
    { key: 'severity', header: 'Severity', render: (row) => <SeverityBadge severity={row.severity} /> },
    { key: 'layer', header: 'Blocked at', render: (row) => <Badge tone="neutral">{row.layer}</Badge> },
    {
      key: 'responseCode',
      header: 'Response',
      align: 'right',
      render: (row) => <span className="mono">{row.responseCode}</span>,
    },
    {
      key: 'timestamp',
      header: 'Blocked at',
      align: 'right',
      render: (row) => <span className="mono" style={{ fontSize: 11.5 }}>{formatDateTime(row.timestamp)}</span>,
      sortValue: (row) => new Date(row.timestamp).getTime(),
    },
    {
      key: 'review',
      header: '',
      sortable: false,
      align: 'right',
      render: (row) => (
        <Button
          size="sm"
          variant={reviewed[row.id] ? 'ghost' : 'secondary'}
          icon={reviewed[row.id] ? undefined : Eye}
          onClick={(event) => {
            event.stopPropagation();
            setSelected(row);
          }}
        >
          {reviewed[row.id] ? 'Reviewed' : 'Review'}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Security monitoring"
        title="Blocked requests"
        description={`${formatNumber(totalBlocked)} blocked requests stored for ${RANGE_MAP[range]?.label?.toLowerCase() ?? 'the selected window'}. Showing the latest ${formatNumber(rows.length)} records.`}
        actions={
          <Button
            icon={Download}
            onClick={() => {
              downloadCsv(
                `aegis-blocked-requests-${range}`,
                [
                  { key: 'id', label: 'Event ID' },
                  { key: 'timestamp', label: 'Blocked at' },
                  { key: 'sourceIp', label: 'Source IP' },
                  { key: 'country', label: 'Country' },
                  { key: 'endpoint', label: 'Endpoint' },
                  { key: 'attackName', label: 'Signature' },
                  { key: 'severity', label: 'Severity' },
                  { key: 'layer', label: 'Layer' },
                  { key: 'reason', label: 'Reason' },
                ],
                rows,
              );
              pushToast(`Exported ${rows.length} blocked requests.`);
            }}
          >
          Export loaded
          </Button>
        }
      />

      {eventsError || statsError ? (
        <div className="form-banner form-banner--error" role="alert">{eventsError || statsError}</div>
      ) : null}
      {isAdmin ? (
        <ChartCard title="Administrator IP controls" subtitle="Active blocks are checked by the request-monitoring middleware">
          {blockListError || blockError ? <div className="form-banner form-banner--error" role="alert">{blockError || blockListError}</div> : null}
          <form className="grid grid--2" onSubmit={createIpBlock}>
            <label className="field">
              <span className="field__label">IP address</span>
              <input className="input" value={ipAddress} onChange={(event) => setIpAddress(event.target.value)} required />
            </label>
            <label className="field">
              <span className="field__label">Duration (minutes)</span>
              <input className="input" type="number" min="1" max="10080" value={blockDuration} onChange={(event) => setBlockDuration(event.target.value)} required />
            </label>
            <label className="field">
              <span className="field__label">Reason</span>
              <input className="input" value={blockReason} onChange={(event) => setBlockReason(event.target.value)} minLength="3" maxLength="500" required />
            </label>
            <div className="field" style={{ alignSelf: 'end' }}>
              <Button type="submit" variant="primary" icon={Ban} disabled={blockBusy}>
                {blockBusy ? 'Applying…' : 'Block IP'}
              </Button>
            </div>
          </form>
          <div className="list-rows" style={{ marginTop: 16 }}>
            {(blockResult?.blocked_ips ?? []).map((block) => (
              <div key={block.ipAddress} className="list-row">
                <div className="list-row__main">
                  <p className="list-row__title mono">{block.ipAddress}</p>
                  <p className="list-row__sub">{block.reason} · {block.blockType === 'admin' ? `Admin ${block.blockedBy ?? ''}` : 'Automatic block'} · expires {formatDateTime(block.expiresAt)}</p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => removeIpBlock(block.ipAddress)}>Unblock</Button>
              </div>
            ))}
            {!blockResult?.blocked_ips?.length ? <p className="record-sub">No active IP blocks.</p> : null}
          </div>
        </ChartCard>
      ) : null}
      {loading && !eventResult ? <p className="record-sub" role="status">Loading blocked requests…</p> : null}

      <div className="grid grid--3">
        <div className="card">
          <div className="card__body stack stack--sm">
            <p className="section-title">Requests blocked</p>
            <p style={{ fontSize: 22, fontWeight: 600, color: 'var(--teal)' }}>{formatNumber(totalBlocked)}</p>
            <p className="record-sub">Denied by inline protection controls.</p>
          </div>
        </div>
        <div className="card">
          <div className="card__body stack stack--sm">
            <p className="section-title">Critical in loaded events</p>
            <p style={{ fontSize: 22, fontWeight: 600, color: 'var(--red)' }}>
              {rows.filter((row) => row.severity === 'Critical').length}
            </p>
            <p className="record-sub">Latest loaded blocked event records.</p>
          </div>
        </div>
        <div className="card">
          <div className="card__body stack stack--sm">
            <p className="section-title">Recorded layer</p>
            <p style={{ fontSize: 22, fontWeight: 600 }}>{byLayer[0]?.label ?? '—'}</p>
            <p className="record-sub">{byLayer[0] ? `${formatNumber(byLayer[0].value)} loaded records` : 'No blocks in range'}</p>
          </div>
        </div>
      </div>

      <ChartCard title="Blocked requests over time">
        <ThreatAreaChart
          data={traffic}
          height={190}
          series={[{ key: 'blocked', label: 'Blocked requests', color: SERIES_COLORS.blocked }]}
        />
      </ChartCard>

      <div className="grid grid--2">
        <ChartCard title="Blocks by protection layer" subtitle="Latest loaded records; source layer is not collected">
          <HBarList items={byLayer.map((item, index) => ({ ...item, tone: index === 0 ? 'red' : 'teal' }))} />
        </ChartCard>
        <ChartCard title="Top blocking reasons" subtitle="Reasons among the latest loaded records">
          <HBarList items={byReason.map((item, index) => ({ ...item, tone: index === 0 ? 'amber' : 'blue' }))} />
        </ChartCard>
      </div>

      <ChartCard flush>
        <DataTable
          rows={rows}
          columns={columns}
          pageSize={10}
          initialSort={{ key: 'timestamp', direction: 'desc' }}
          searchPlaceholder="Search request ID, IP, endpoint or signature…"
          getSearchText={(row) =>
            [row.id, row.sourceIp, row.country, row.endpoint, row.attackName, row.layer, row.reason]
              .join(' ')
              .toLowerCase()
          }
          filters={[
            {
              key: 'layer',
              label: 'Layer',
              options: Array.from(new Set(rows.map((row) => row.layer))).map((value) => ({
                value,
                label: value,
              })),
            },
            {
              key: 'severity',
              label: 'Severity',
              options: ['Critical', 'High', 'Medium', 'Low'].map((value) => ({ value, label: value })),
            },
          ]}
          onRowClick={(row) => setSelected(row)}
          onExport={(filtered) => {
            downloadCsv(
              `aegis-blocked-requests-filtered-${range}`,
              [
                { key: 'id', label: 'Event ID' },
                { key: 'timestamp', label: 'Blocked at' },
                { key: 'sourceIp', label: 'Source IP' },
                { key: 'endpoint', label: 'Endpoint' },
                { key: 'attackName', label: 'Signature' },
                { key: 'layer', label: 'Layer' },
              ],
              filtered,
            );
            pushToast(`Exported ${filtered.length} rows.`);
          }}
          emptyTitle="No blocked requests in this view"
          emptyText="All matching requests were allowed, or your filters exclude them."
          emptyIcon={Ban}
        />
      </ChartCard>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Blocked request"
        subtitle={selected ? `${selected.id} · ${formatDateTime(selected.timestamp)}` : undefined}
        footer={
          <>
            <Button onClick={() => setSelected(null)}>Close</Button>
            <Button
              variant="primary"
              icon={Ban}
              onClick={() => {
                if (!selected) return;
                setReviewed((current) => ({ ...current, [selected.id]: !current[selected.id] }));
                pushToast(
                  reviewed[selected.id]
                    ? 'Removed from this session review list.'
                    : 'Marked for review in this browser session.',
                  'info',
                );
                setSelected(null);
              }}
            >
              {selected && reviewed[selected.id] ? 'Remove from review' : 'Mark for review'}
            </Button>
          </>
        }
      >
        {selected ? (
          <>
            <div className="inline">
              <SeverityBadge severity={selected.severity} />
              <Badge tone="teal">{selected.responseCode}</Badge>
              <Badge tone="neutral">{selected.layer}</Badge>
              {reviewed[selected.id] ? <Badge tone="medium">Marked for review</Badge> : null}
            </div>
            <div className="meta-list">
              <div className="meta-row">
                <span>Source address</span>
                <span className="mono">
                  {selected.sourceIp} · {selected.country}
                </span>
              </div>
              <div className="meta-row">
                <span>Endpoint</span>
                <span className="mono">{selected.endpoint}</span>
              </div>
              <div className="meta-row">
                <span>Attack category</span>
                <span>{selected.attackName}</span>
              </div>
              <div className="meta-row">
                <span>Blocking reason</span>
                <span style={{ textAlign: 'right', maxWidth: 260 }}>{selected.reason}</span>
              </div>
              <div className="meta-row">
                <span>Matched rule</span>
                <span className="mono">{selected.rule}</span>
              </div>
              <div className="meta-row">
                <span>Timestamp</span>
                <span className="mono">{formatDateTime(selected.timestamp)}</span>
              </div>
            </div>
            <div className="notice">
              <Ban size={15} style={{ flex: '0 0 auto', color: 'var(--teal)' }} />
              <span>
                This blocked record was stored by the backend. Review flags are local to this browser session only.
              </span>
            </div>
          </>
        ) : null}
      </Modal>
    </>
  );
}
