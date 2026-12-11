import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { useApiResource } from '../lib/useApiResource';
import { formatDateTime, initials } from '../lib/format';
import { Badge, ChartCard, PageHeader } from '../components/ui/Primitives';

export default function AdminUsers() {
  const { user } = useApp();
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const query = useMemo(() => {
    const params = new URLSearchParams({ limit: '100' });
    if (search.trim()) params.set('q', search.trim());
    if (roleFilter) params.set('role', roleFilter);
    if (activeFilter) params.set('active', activeFilter);
    return `/admin/users?${params}`;
  }, [search, roleFilter, activeFilter]);
  const { data: result, error: usersError, loading, reload } = useApiResource(query);
  const { data: auditResult, error: auditError, reload: reloadAudit } = useApiResource('/admin/audit-logs?limit=100');
  const accounts = result?.users ?? [];
  const auditLogs = auditResult?.audit_logs ?? [];

  const updateAccount = async (account, field, value) => {
    setBusyId(account.id);
    setError('');
    try {
      await apiRequest(`/admin/users/${account.id}/${field}`, {
        method: 'PATCH',
        body: field === 'role' ? { role: value } : { active: value },
      });
      reload();
      reloadAudit();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyId('');
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Administrator"
        title="User management"
        description="Manage persisted accounts, roles, and active status. Administrative changes are audit logged."
        actions={<Badge tone="teal">{result?.total ?? 0} accounts</Badge>}
      />

      {error || usersError || auditError ? (
        <div className="form-banner form-banner--error" role="alert">{error || usersError || auditError}</div>
      ) : null}

      <ChartCard title="Workspace accounts" subtitle="Account changes are enforced by the backend">
        <div className="grid grid--3" style={{ marginBottom: 14 }}>
          <label className="field">
            <span className="field__label">Search name or email</span>
            <input className="input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">Role</span>
            <select className="select" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
              <option value="">All roles</option>
              <option value="admin">Admin</option>
              <option value="analyst">Analyst</option>
            </select>
          </label>
          <label className="field">
            <span className="field__label">Status</span>
            <select className="select" value={activeFilter} onChange={(event) => setActiveFilter(event.target.value)}>
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Disabled</option>
            </select>
          </label>
        </div>
        {loading ? <p className="record-sub" role="status">Loading accounts…</p> : null}
        <div className="list-rows">
          {accounts.map((account) => {
            const isSelf = account.id === user?.id;
            const isBusy = busyId === account.id;
            return (
              <div key={account.id} className="list-row">
                <span className="avatar avatar--sm">{initials(account.name)}</span>
                <div className="list-row__main">
                  <p className="list-row__title">{account.name}{isSelf ? <span className="record-sub"> · you</span> : null}</p>
                  <p className="list-row__sub">{account.email} · joined {account.joined}</p>
                </div>
                <label className="field" style={{ maxWidth: 130 }}>
                  <span className="field__label">Role</span>
                  <select
                    className="select"
                    value={account.role}
                    disabled={isSelf || isBusy}
                    onChange={(event) => updateAccount(account, 'role', event.target.value)}
                    aria-label={`Role for ${account.name}`}
                  >
                    <option value="analyst">Analyst</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
                <Badge tone={account.active ? 'teal' : 'neutral'}>{account.active ? 'Active' : 'Disabled'}</Badge>
                <button
                  type="button"
                  className={`btn btn--sm ${account.active ? 'btn--danger' : 'btn--secondary'}`}
                  disabled={isSelf || isBusy}
                  onClick={() => updateAccount(account, 'status', !account.active)}
                  aria-label={`${account.active ? 'Disable' : 'Enable'} ${account.name}`}
                >
                  {isBusy ? 'Saving…' : account.active ? 'Disable' : 'Enable'}
                </button>
              </div>
            );
          })}
          {!loading && !accounts.length ? <p className="record-sub">No accounts are stored.</p> : null}
        </div>
        <p className="record-sub" style={{ marginTop: 12 }}>
          Your own role and active status cannot be changed here. Creating the first administrator is handled by the backend operator command.
        </p>
      </ChartCard>

      <ChartCard title="Administrative audit history" subtitle="Role and account-status changes recorded by the backend">
        <div className="list-rows">
          {auditLogs.map((entry) => (
            <div key={entry.id} className="list-row">
              <div className="list-row__main">
                <p className="list-row__title">{entry.action}</p>
                <p className="list-row__sub">
                  Actor {entry.actorId} · target {entry.targetUserId ?? '—'} · {JSON.stringify(entry.changes)}
                </p>
              </div>
              <span className="record-sub mono">{formatDateTime(entry.timestamp)}</span>
            </div>
          ))}
          {!auditLogs.length ? <p className="record-sub">No administrative changes have been logged.</p> : null}
        </div>
      </ChartCard>
    </>
  );
}
