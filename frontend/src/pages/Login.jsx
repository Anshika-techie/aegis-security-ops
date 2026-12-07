import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, Checkbox, Field, TextField } from '../components/ui/Primitives';
import { Modal } from '../components/ui/Overlays';

const REMEMBER_KEY = 'aegis.rememberedEmail';

export default function Login() {
  const { user, authReady, authError, login } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState(() => window.localStorage.getItem(REMEMBER_KEY) ?? '');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(() => Boolean(window.localStorage.getItem(REMEMBER_KEY)));
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);

  useEffect(() => {
    if (!forgotOpen) {
      setForgotSent(false);
      setForgotEmail('');
    }
  }, [forgotOpen]);

  if (!authReady) {
    return <div className="auth-shell" role="status">Checking your session…</div>;
  }

  if (user) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />;
  }

  function validate() {
    const next = {};
    if (!email.trim()) next.email = 'Enter your work email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Enter a valid email address.';
    if (!password) next.password = 'Enter your password.';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    if (!validate()) return;

    setSubmitting(true);
    const result = await login(email, password);
    setSubmitting(false);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    if (remember) window.localStorage.setItem(REMEMBER_KEY, email.trim());
    else window.localStorage.removeItem(REMEMBER_KEY);
    const fallback = result.user.role === 'admin' ? '/admin' : '/dashboard';
    navigate(location.state?.from ?? fallback, { replace: true });
  }

  return (
    <div className="auth-shell">
      <section className="auth-brand" aria-label="Aegis Security Operations">
        <div className="auth-brand__inner">
          <div className="auth-logo">
            <span className="brand-mark brand-mark--lg" aria-hidden="true">
              <Shield size={22} strokeWidth={2} />
            </span>
            <span className="brand-text">
              <strong>AEGIS</strong>
              <span>Security Operations</span>
            </span>
          </div>

          <div className="auth-hero">
            <p className="auth-eyebrow">Unified detection &amp; response</p>
            <h1>Every request watched. Every threat accounted for.</h1>
            <p className="auth-hero__text">
              Aegis records suspicious API requests and authentication activity in a role-aware
              workspace for security teams.
            </p>
            <ul className="auth-features">
              <li>
                <ShieldCheck size={15} aria-hidden="true" />
                Request inspection and persisted security events through the Flask API
              </li>
              <li>
                <ShieldCheck size={15} aria-hidden="true" />
                Separate analyst and administrator access
              </li>
              <li>
                <ShieldCheck size={15} aria-hidden="true" />
                Reports and account preferences backed by MongoDB
              </li>
            </ul>
          </div>

          <div className="auth-status">
            <span className="auth-status__dot" aria-hidden="true" />
            <div>
              <strong>API-backed security workspace</strong>
              <span>Start the Flask API and configure MongoDB to sign in</span>
            </div>
            <span className="auth-status__metric">Role-based</span>
          </div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="auth-card__head">
            <h2>Welcome back</h2>
          </div>

          {formError ? (
            <div className="form-banner form-banner--error" role="alert">
              {formError}
            </div>
          ) : null}
          {authError ? (
            <div className="form-banner form-banner--error" role="alert">
              {authError}
            </div>
          ) : null}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <TextField
              label="Work email"
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@company.com"
              icon={Mail}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
              }}
              error={errors.email}
            />

            <Field label="Password" htmlFor="login-password" error={errors.password}>
              <div className="input-wrap input-wrap--icon">
                <Lock className="input-wrap__icon" size={15} aria-hidden="true" />
                <input
                  id="login-password"
                  className={`input input--password ${errors.password ? 'input--invalid' : ''}`.trim()}
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
                  }}
                />
                <button
                  type="button"
                  className="input-action"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </Field>

            <div className="auth-form__row">
              <Checkbox label="Remember me" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
              <button type="button" className="link-btn" onClick={() => setForgotOpen(true)}>
                Forgot password?
              </button>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              block
              disabled={submitting}
              trailingIcon={submitting ? null : ArrowRight}
            >
              {submitting ? 'Verifying credentials…' : 'Sign in'}
            </Button>
          </form>

          <p className="auth-switch">
            Need an account? <Link to="/register">Create one</Link>
          </p>
        </div>
      </section>

      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Reset your password"
        subtitle="Password recovery is not configured for this installation."
        size="sm"
        footer={
          <>
            <Button onClick={() => setForgotOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!forgotEmail.trim()}
              onClick={() => {
                if (forgotEmail.trim()) setForgotSent(true);
              }}
            >
              Send reset link
            </Button>
          </>
        }
      >
        {forgotSent ? (
          <div className="form-banner form-banner--success" role="status">
            <Check size={15} aria-hidden="true" />
            Password recovery is not configured. Contact your workspace administrator for help accessing
            {` ${forgotEmail}`}.
          </div>
        ) : (
          <>
            <p className="modal-copy">
              Enter the email associated with your workspace and we will send instructions to reset your
              password.
            </p>
            <TextField
              label="Work email"
              type="email"
              icon={Mail}
              placeholder="you@company.com"
              value={forgotEmail}
              onChange={(event) => setForgotEmail(event.target.value)}
            />
          </>
        )}
      </Modal>
    </div>
  );
}
