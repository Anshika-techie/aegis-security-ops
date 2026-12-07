import { useState } from 'react';
import { LogOut, Save, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatDate, initials } from '../lib/format';
import { Badge, Button, ChartCard, PageHeader, TextField } from '../components/ui/Primitives';

export default function Profile() {
  const { user, isAdmin, updateUser, logout, pushToast } = useApp();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: user?.name ?? '',
    email: user?.email ?? '',
    title: user?.title ?? '',
    phone: user?.phone ?? '',
    location: user?.location ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dirty = Object.entries(form).some(([key, value]) => value !== (user?.[key] ?? ''));

  const saveProfile = async (event) => {
    if (event) event.preventDefault();
    setSaving(true);
    setError('');
    const result = await updateUser(form);
    setSaving(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setForm({
      name: result.user.name ?? '',
      email: result.user.email ?? '',
      title: result.user.title ?? '',
      phone: result.user.phone ?? '',
      location: result.user.location ?? '',
    });
    pushToast('Profile saved to your account.');
  };

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Profile & account"
        description="Identity and role details from your authenticated Aegis account."
        actions={
          <Button variant="primary" icon={Save} disabled={!dirty || saving} onClick={() => saveProfile()}>
            {saving ? 'Saving…' : 'Save profile'}
          </Button>
        }
      />
      {error ? <div className="form-banner form-banner--error" role="alert">{error}</div> : null}

      <div className="grid grid--2-1">
        <ChartCard title="Profile information" subtitle="Changes are saved to your user record">
          <div className="profile-head" style={{ marginBottom: 18 }}>
            <span className="avatar">{initials(user?.name)}</span>
            <div className="profile-head__meta">
              <h2>{user?.name}</h2>
              <p>{user?.title || 'No job title set'}</p>
              <div className="inline" style={{ gap: 6 }}>
                <Badge tone={isAdmin ? 'teal' : 'neutral'} dot>{isAdmin ? 'Administrator' : 'Security analyst'}</Badge>
                {user?.department ? <Badge tone="neutral">{user.department}</Badge> : null}
              </div>
            </div>
          </div>

          <form className="grid grid--2" onSubmit={saveProfile}>
            <TextField label="Full name" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
            <TextField label="Work email" type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} />
            <TextField label="Job title" value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} />
            <TextField label="Phone" value={form.phone} placeholder="+44 20 0000 0000" onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} />
            <TextField label="Location" value={form.location} onChange={(event) => setForm((current) => ({ ...current, location: event.target.value }))} />
            <div className="field">
              <span className="field__label">Account ID</span>
              <input className="input mono" value={user?.id ?? ''} readOnly aria-readonly="true" />
            </div>
          </form>
        </ChartCard>

        <div className="stack">
          <ChartCard title="Account details">
            <div className="meta-list">
              <div className="meta-row"><span>Member since</span><span className="mono">{formatDate(user?.joined)}</span></div>
              <div className="meta-row"><span>Role</span><span>{user?.role ?? 'Unknown'}</span></div>
              <div className="meta-row"><span>Account status</span><span>{user?.active === false ? 'Disabled' : 'Active'}</span></div>
              <div className="meta-row"><span>Authentication</span><span>Backend-issued access token</span></div>
            </div>
          </ChartCard>

          <ChartCard title="Account security" subtitle="Security controls currently available">
            <div className="notice">
              <ShieldCheck size={15} style={{ flex: '0 0 auto', color: 'var(--teal)' }} />
              <span>Multi-factor authentication, password changes, and sign-in alert controls are not implemented in the current API.</span>
            </div>
            <p className="record-sub" style={{ marginTop: 14 }}>
              Contact an administrator for account access or role changes.
            </p>
          </ChartCard>
        </div>
      </div>

      <ChartCard title="Current session" subtitle="Authenticated session in this browser">
        <div className="list-row">
          <div className="list-row__main">
            <p className="list-row__title">This browser</p>
            <p className="list-row__sub">Session token stored for this browser tab.</p>
          </div>
          <Badge tone="teal">Current</Badge>
          <Button
            size="sm"
            variant="danger"
            icon={LogOut}
            onClick={() => {
              logout();
              navigate('/login', { replace: true });
            }}
          >
            Sign out
          </Button>
        </div>
      </ChartCard>

      <div className="grid grid--2">
        <ChartCard title="Account security score" subtitle="Not available">
          <p className="record-sub">The backend does not calculate an account security score.</p>
        </ChartCard>

        <ChartCard title="Session management" subtitle="Additional session controls">
          <p className="record-sub">Listing and revoking other sessions are not supported by the current API.</p>
        </ChartCard>
      </div>
    </>
  );
}
