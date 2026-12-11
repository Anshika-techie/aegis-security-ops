import { useState } from 'react';
import { Globe2, Plus, Search, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { useApiResource } from '../lib/useApiResource';
import { formatDateTime } from '../lib/format';
import {
  Badge, Button, ChartCard, PageHeader, SearchInput, SelectField,
} from '../components/ui/Primitives';

const TYPES = ['ipv4', 'domain', 'sha256', 'url'];
const EMPTY_FORM = {
  value: '',
  type: 'domain',
  source: '',
  description: '',
  confidence: '50',
  tags: '',
  active: true,
};

export default function Intelligence() {
  const { isAdmin, pushToast } = useApp();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const query = `/intelligence?limit=500${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ''}`;
  const { data, error, loading, reload } = useApiResource(query);
  const entries = data?.entries ?? [];

  const startCreate = () => {
    setEditing('new');
    setForm(EMPTY_FORM);
    setFormError('');
  };
  const startEdit = (entry) => {
    setEditing(entry.id);
    setForm({
      value: entry.value,
      type: entry.type,
      source: entry.source,
      description: entry.description,
      confidence: String(entry.confidence),
      tags: entry.tags.join(', '),
      active: entry.active,
    });
    setFormError('');
  };
  const closeForm = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError('');
    const body = {
      ...form,
      confidence: Number(form.confidence),
      tags: form.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    };
    const path = editing === 'new' ? '/admin/intelligence' : `/admin/intelligence/${editing}`;
    try {
      await apiRequest(path, { method: editing === 'new' ? 'POST' : 'PATCH', body });
      pushToast(editing === 'new' ? 'Threat intelligence entry added.' : 'Threat intelligence entry updated.');
      closeForm();
      reload();
    } catch (requestError) {
      setFormError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const deactivate = async (entry) => {
    try {
      await apiRequest(`/admin/intelligence/${entry.id}`, { method: 'DELETE' });
      pushToast('Intelligence entry deactivated.');
      reload();
    } catch (requestError) {
      setFormError(requestError.message);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow={isAdmin ? 'Administrator · Intelligence' : 'Workspace · Intelligence'}
        title="Threat intelligence"
        description={isAdmin
          ? 'Manage persistent indicators and advisories shared with Analysts.'
          : 'Search active threat intelligence entries maintained by Administrators.'}
        actions={isAdmin ? <Button variant="primary" icon={Plus} onClick={startCreate}>Add entry</Button> : null}
      />
      {error ? <div className="form-banner form-banner--error" role="alert">{error}</div> : null}
      {formError && !editing ? <div className="form-banner form-banner--error" role="alert">{formError}</div> : null}

      {editing ? (
        <ChartCard title={editing === 'new' ? 'New intelligence entry' : 'Edit intelligence entry'}>
          {formError ? <div className="form-banner form-banner--error" role="alert">{formError}</div> : null}
          <form className="stack" onSubmit={save}>
            <div className="grid grid--2">
              <label className="field">
                <span className="field__label">Indicator / value</span>
                <input className="input mono" value={form.value} onChange={(event) => setForm((current) => ({ ...current, value: event.target.value }))} maxLength="500" required />
              </label>
              <SelectField
                label="Type"
                value={form.type}
                onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))}
                options={TYPES.map((type) => ({ value: type, label: type.toUpperCase() }))}
              />
              <label className="field">
                <span className="field__label">Source</span>
                <input className="input" value={form.source} onChange={(event) => setForm((current) => ({ ...current, source: event.target.value }))} maxLength="200" />
              </label>
              <label className="field">
                <span className="field__label">Confidence (0–100)</span>
                <input className="input" type="number" min="0" max="100" value={form.confidence} onChange={(event) => setForm((current) => ({ ...current, confidence: event.target.value }))} required />
              </label>
              <label className="field">
                <span className="field__label">Tags (comma-separated)</span>
                <input className="input" value={form.tags} onChange={(event) => setForm((current) => ({ ...current, tags: event.target.value }))} />
              </label>
              <label className="field">
                <span className="field__label">Description</span>
                <input className="input" value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} maxLength="2000" />
              </label>
            </div>
            {editing !== 'new' ? (
              <label className="inline">
                <input type="checkbox" checked={form.active} onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))} />
                <span>Active and visible to Analysts</span>
              </label>
            ) : null}
            <div className="inline">
              <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : 'Save entry'}</Button>
              <Button type="button" variant="ghost" icon={X} onClick={closeForm}>Cancel</Button>
            </div>
          </form>
        </ChartCard>
      ) : null}

      <ChartCard
        title="Persistent indicators"
        subtitle={`${data?.total ?? entries.length} matching entries`}
        actions={<Badge tone="teal" dot>MongoDB-backed</Badge>}
      >
        <SearchInput value={search} onChange={setSearch} placeholder="Search indicator, source, tag or description…" />
        {loading && !data ? <p className="notice" role="status">Loading intelligence entries…</p> : null}
        {!loading && entries.length === 0 ? (
          <div className="notice" style={{ marginTop: 14 }}>
            <Globe2 size={15} aria-hidden="true" />
            <span>No intelligence entries match. Admins can add entries for the team.</span>
          </div>
        ) : null}
        <div className="list-rows" style={{ marginTop: 12 }}>
          {entries.map((entry) => (
            <article key={entry.id} className="list-row">
              <div className="list-row__main">
                <div className="inline">
                  <strong className="mono">{entry.value}</strong>
                  <Badge tone="neutral">{entry.type}</Badge>
                  <Badge tone={entry.active ? 'teal' : 'neutral'}>{entry.active ? 'Active' : 'Inactive'}</Badge>
                </div>
                <p className="list-row__sub">
                  {entry.source || 'Source not specified'} · confidence {entry.confidence}% · updated {formatDateTime(entry.updatedAt)}
                </p>
                {entry.description ? <p className="list-row__sub">{entry.description}</p> : null}
                {entry.tags.length ? <div className="tag-row">{entry.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</div> : null}
              </div>
              {isAdmin ? (
                <div className="inline">
                  <Button size="sm" variant="ghost" onClick={() => startEdit(entry)}>Edit</Button>
                  {entry.active ? <Button size="sm" variant="ghost" onClick={() => deactivate(entry)}>Deactivate</Button> : null}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </ChartCard>
    </>
  );
}
