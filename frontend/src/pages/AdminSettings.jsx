import { useEffect, useState } from 'react';
import { Save, Settings } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useApiResource } from '../lib/useApiResource';
import { Button, ChartCard, PageHeader } from '../components/ui/Primitives';

export default function AdminSettings() {
  const { data, error, loading, reload } = useApiResource('/admin/system-settings');
  const [duration, setDuration] = useState('15');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (data?.settings?.ipBlockDurationMinutes !== undefined) {
      setDuration(String(data.settings.ipBlockDurationMinutes));
    }
  }, [data]);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setSaveError('');
    setSaved(false);
    try {
      await apiRequest('/admin/system-settings', {
        method: 'PUT',
        body: { settings: { ipBlockDurationMinutes: Number(duration) } },
      });
      setSaved(true);
      reload();
    } catch (requestError) {
      setSaveError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Administrator · System"
        title="System settings"
        description="Only supported global settings are shown. Updates are persisted and audited."
      />
      {error || saveError ? <div className="form-banner form-banner--error" role="alert">{saveError || error}</div> : null}
      {saved ? <div className="form-banner form-banner--success" role="status">System setting saved.</div> : null}
      <ChartCard title="Security operations" subtitle="Effective backend-wide policy settings">
        <form className="stack" onSubmit={save}>
          <label className="field">
            <span className="field__label">Automatic failed-login IP block duration (minutes)</span>
            <input
              className="input"
              type="number"
              min="1"
              max="1440"
              value={duration}
              onChange={(event) => setDuration(event.target.value)}
              disabled={loading}
              required
            />
            <span className="field__hint">Applies to blocks created by the brute-force detection rule. Range: 1–1440 minutes.</span>
          </label>
          <div className="notice">
            <Settings size={15} aria-hidden="true" />
            <span>Changes are stored in MongoDB, take effect in the backend without a restart, and create an audit record.</span>
          </div>
          <Button type="submit" variant="primary" icon={Save} disabled={saving || loading}>
            {saving ? 'Saving…' : 'Save system settings'}
          </Button>
        </form>
      </ChartCard>
    </>
  );
}
