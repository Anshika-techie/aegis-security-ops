import { Navigate, useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';

/** Frontend navigation guard; the backend remains authoritative for API access. */
export default function ProtectedRoute({ children, adminOnly = false, role }) {
  const { user, authReady } = useApp();
  const location = useLocation();

  if (!authReady) {
    return <div className="page-loading" role="status">Checking your session…</div>;
  }

  if (!user) {
    return <Navigate to="/" replace state={{ from: location.pathname }} />;
  }

  const requiredRole = adminOnly ? 'admin' : role;
  if (requiredRole && user.role !== requiredRole) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />;
  }

  return children ?? null;
}
