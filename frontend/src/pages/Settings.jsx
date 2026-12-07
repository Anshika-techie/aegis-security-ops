import { useEffect, useState } from 'react';
import { Save, ShieldCheck, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { useApiResource } from '../lib/useApiResource';
import { RANGES, RANGE_MAP } from '../data/mock';
import { initials } from '../lib/format';
import { Badge, Button, ChartCard, PageHeader, SelectField, Toggle } from '../components/ui/Primitives';

const SECTIONS = [
  { id: 'notifications', label: 'Notifications' },
  { id: 'detection', label: 'Detection' },
  { id: 'defaults', label: 'Workspace defaults' },
  { id: 'team', label: 'Team access' },
];

const DEFAULT_SETTINGS = {
  notifications: { critical: true, dailyDigest: true, weeklyReport: true, productUpdates: false },
  detection: { autoBlock: true, stepUp: true, botMitigation: true, retainPayloads: false },
  defaults: { range: '30d', timezone: 'UTC', density: 'comfortable', timeout: '30' },
};

export default function Settings() {
  const { user, isAdmin, range, setRange, pushToast } = useApp();
  const navigate = useNavigate();
  const [section, setSection] = useState('notifications');
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const { data: saved, error: settingsError, loading } = useApiResource('/auth/settings');
  const { data: teamResult } = useApiResource(isAdmin ? '/admin/users?limit=100' : '/auth/me');

  useEffect(() => {
    if (saved?.settings) {
      setSettings({
        notifications: { ...DEFAULT_SETTINGS.notifications, ...saved.settings.notifications },
        detection: { ...DEFAULT_SETTINGS.detection, ...saved.settings.detection },
        defaults: { ...DEFAULT_SETTINGS.defaults, ...saved.settings.defaults },
      });
    }
  }, [saved]);

  const updateSection = (sectionName, key, value) => {
    setSettings((current) => ({
      ...current,
      [sectionName]: { ...current[sectionName], [key]: value },
    }));
  };

  const saveSettings = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const result = await apiRequest('/auth/settings', {
        method: 'PUT',
        body: { settings },
      });
      setSettings({
        notifications: { ...DEFAULT_SETTINGS.notifications, ...result.settings.notifications },
        detection: { ...DEFAULT_SETTINGS.detection, ...result.settings.detection },
        defaults: { ...DEFAULT_SETTINGS.defaults, ...result.settings.defaults },
      });
      setRange(result.settings.defaults?.range ?? range);
      pushToast('Settings saved to your account.');
    } catch (error) {
      setSaveError(error.message);
    } finally {
      setSaving(false);
    }
  };

  const team = teamResult?.users ?? [];

  return (
    <>
      <PageHeader
        eyebrow={isAdmin ? 'Administrator' : 'Workspace'}
        title="Settings"
        description="Account preferences stored with your Aegis user record."
        actions={
          <Button variant="primary" icon={Save} onClick={saveSettings} disabled={saving || loading || Boolean(settingsError)}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
        }
      />

      {settingsError || saveError ? (
        <div className="form-banner form-banner--error" role="alert">{saveError || settingsError}</div>
      ) : null}

      <nav className="inline" aria-label="Settings sections" style={{ gap: 4 }}>
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`btn btn--sm ${section === item.id ? 'btn--primary' : 'btn--ghost'}`}
            onClick={() => setSection(item.id)}
            aria-pressed={section === item.id}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {section === 'notifications' ? (
        <ChartCard title="Notification preferences" subtitle="Saved to this account; delivery integration is not configured">
          <Toggle label="Critical threat alerts" description="Immediate notification when a critical detection is blocked or escalated." checked={settings.notifications.critical} onChange={(value) => updateSection('notifications', 'critical', value)} />
          <Toggle label="Daily detection digest" description="A single summary of detections and containment actions each morning." checked={settings.notifications.dailyDigest} onChange={(value) => updateSection('notifications', 'dailyDigest', value)} />
          <Toggle label="Weekly report delivery" description="Receive the generated weekly security report by email." checked={settings.notifications.weeklyReport} onChange={(value) => updateSection('notifications', 'weeklyReport', value)} />
          <Toggle label="Product and rule updates" description="Changes to detection rules, signatures and platform releases." checked={settings.notifications.productUpdates} onChange={(value) => updateSection('notifications', 'productUpdates', value)} />
        </ChartCard>
      ) : null}

      {section === 'detection' ? (
        <ChartCard title="Detection preferences" subtitle="Persisted to your account; these preferences do not change backend inspection policy">
          <Toggle label="Automatic blocking" description="Preference for denying requests that match a critical signature." checked={settings.detection.autoBlock} onChange={(value) => updateSection('detection', 'autoBlock', value)} />
          <Toggle label="Step-up authentication" description="Preference for challenging suspicious sessions with additional verification." checked={settings.detection.stepUp} onChange={(value) => updateSection('detection', 'stepUp', value)} />
          <Toggle label="Bot mitigation" description="Preference for behavioural scoring of automated clients." checked={settings.detection.botMitigation} onChange={(value) => updateSection('detection', 'botMitigation', value)} />
          <Toggle label="Retain request payloads" description="Preference for storing offending payload snapshots; backend payload retention is not implemented." checked={settings.detection.retainPayloads} onChange={(value) => updateSection('detection', 'retainPayloads', value)} />
          <div className="notice" style={{ marginTop: 14 }}>
            <ShieldCheck size={15} style={{ flex: '0 0 auto', color: 'var(--teal)' }} />
            <span>These are saved preferences only. Runtime detection settings are not configurable through the current API.</span>
          </div>
        </ChartCard>
      ) : null}

      {section === 'defaults' ? (
        <ChartCard title="Workspace defaults" subtitle="Preferences saved with your account">
          <div className="grid grid--2">
            <SelectField label="Default date range" value={settings.defaults.range} onChange={(event) => updateSection('defaults', 'range', event.target.value)} options={RANGES.map((item) => ({ value: item.id, label: item.label }))} hint={`Currently viewing ${RANGE_MAP[range]?.label?.toLowerCase()}.`} />
            <SelectField label="Reporting timezone" value={settings.defaults.timezone} onChange={(event) => updateSection('defaults', 'timezone', event.target.value)} options={[
              { value: 'UTC', label: 'UTC' },
              { value: 'Europe/London', label: 'Europe/London' },
              { value: 'Europe/Berlin', label: 'Europe/Berlin' },
              { value: 'America/New_York', label: 'America/New_York' },
            ]} />
            <SelectField label="Table density" value={settings.defaults.density} onChange={(event) => updateSection('defaults', 'density', event.target.value)} options={[
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'compact', label: 'Compact' },
            ]} />
            <SelectField label="Session timeout preference" value={settings.defaults.timeout} onChange={(event) => updateSection('defaults', 'timeout', event.target.value)} options={[
              { value: '15', label: '15 minutes' },
              { value: '30', label: '30 minutes' },
              { value: '60', label: '60 minutes' },
            ]} hint="Saved as a preference; backend session expiry is managed by token configuration." />
          </div>
        </ChartCard>
      ) : null}

      {section === 'team' ? (
        <ChartCard
          title="Team access"
          subtitle={isAdmin ? 'Accounts and roles from the backend' : 'Account directory is restricted to administrators'}
          actions={<Badge tone={isAdmin ? 'teal' : 'neutral'}>{isAdmin ? 'Admin controls' : 'View restricted'}</Badge>}
        >
          {isAdmin ? (
            <>
              <div className="list-rows">
                {team.map((member) => (
                  <div key={member.id} className="list-row">
                    <span className="avatar avatar--sm">{initials(member.name)}</span>
                    <div className="list-row__main">
                      <p className="list-row__title">{member.name}{member.email === user?.email ? <span className="record-sub"> · you</span> : null}</p>
                      <p className="list-row__sub">{member.email} · {member.role}</p>
                    </div>
                    <Badge tone={member.status === 'active' ? 'teal' : 'neutral'}>{member.status}</Badge>
                  </div>
                ))}
                {!team.length ? <p className="record-sub">No accounts are available.</p> : null}
              </div>
              <Button size="sm" variant="ghost" icon={Users} onClick={() => navigate('/admin/users')} style={{ marginTop: 14 }}>
                Manage accounts
              </Button>
            </>
          ) : (
            <div className="notice">Only administrators can view and manage workspace accounts.</div>
          )}
        </ChartCard>
      ) : null}
    </>
  );
}
