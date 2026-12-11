import { useEffect, useState } from 'react';
import { BookOpenCheck, Save } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useApiResource } from '../lib/useApiResource';
import { Badge, Button, ChartCard, PageHeader, SelectField, Toggle } from '../components/ui/Primitives';

const SEVERITIES = ['critical', 'high', 'medium', 'low'];

export default function DetectionRules() {
  const { data, error, loading, reload } = useApiResource('/admin/detection-rules');
  const [rules, setRules] = useState([]);
  const [savingId, setSavingId] = useState('');
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (data?.rules) setRules(data.rules);
  }, [data]);

  const update = (id, patch) => {
    setRules((current) => current.map((rule) => rule.ruleId === id ? { ...rule, ...patch } : rule));
  };

  const save = async (rule) => {
    setSavingId(rule.ruleId);
    setSaveError('');
    setNotice('');
    const body = { enabled: rule.enabled, severity: rule.severity };
    if (rule.threshold !== null && rule.threshold !== undefined) body.threshold = Number(rule.threshold);
    if (rule.windowSeconds !== null && rule.windowSeconds !== undefined) body.windowSeconds = Number(rule.windowSeconds);
    try {
      await apiRequest(`/admin/detection-rules/${rule.ruleId}`, { method: 'PATCH', body });
      setNotice(`${rule.name} saved and applied to request inspection.`);
      reload();
    } catch (requestError) {
      setSaveError(requestError.message);
    } finally {
      setSavingId('');
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Administrator · Detection"
        title="Detection rules"
        description="These persisted rules configure the Flask request-inspection engine."
        actions={<Badge tone="teal" dot>{rules.filter((rule) => rule.enabled).length} enabled</Badge>}
      />
      {error || saveError ? <div className="form-banner form-banner--error" role="alert">{saveError || error}</div> : null}
      {notice ? <div className="form-banner form-banner--success" role="status">{notice}</div> : null}
      {loading && !data ? <div className="notice" role="status">Loading detection rules…</div> : null}
      <div className="stack">
        {rules.map((rule) => (
          <ChartCard
            key={rule.ruleId}
            title={rule.name}
            subtitle={rule.description}
            actions={<Badge tone={rule.enabled ? 'teal' : 'neutral'}>{rule.enabled ? 'Enabled' : 'Disabled'}</Badge>}
          >
            <div className="grid grid--2">
              <Toggle
                label="Rule enabled"
                description="Changes are persisted and used by incoming request inspection."
                checked={rule.enabled}
                onChange={(enabled) => update(rule.ruleId, { enabled })}
              />
              <SelectField
                label="Event severity"
                value={rule.severity}
                onChange={(event) => update(rule.ruleId, { severity: event.target.value })}
                options={SEVERITIES.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))}
              />
              {rule.threshold !== null && rule.threshold !== undefined ? (
                <label className="field">
                  <span className="field__label">{rule.ruleId === 'abnormal_request_rate' ? 'Maximum requests per window' : 'Failed login threshold'}</span>
                  <input
                    className="input"
                    type="number"
                    min="1"
                    max="100000"
                    value={rule.threshold}
                    onChange={(event) => update(rule.ruleId, { threshold: event.target.value })}
                  />
                </label>
              ) : null}
              {rule.ruleId === 'abnormal_request_rate' ? (
                <label className="field">
                  <span className="field__label">Window duration (seconds)</span>
                  <input
                    className="input"
                    type="number"
                    min="1"
                    max="3600"
                    value={rule.windowSeconds}
                    onChange={(event) => update(rule.ruleId, { windowSeconds: event.target.value })}
                  />
                </label>
              ) : null}
            </div>
            <Button
              variant="primary"
              size="sm"
              icon={BookOpenCheck}
              trailingIcon={Save}
              disabled={savingId === rule.ruleId}
              onClick={() => save(rule)}
              style={{ marginTop: 16 }}
            >
              {savingId === rule.ruleId ? 'Saving…' : 'Save rule'}
            </Button>
          </ChartCard>
        ))}
      </div>
    </>
  );
}
