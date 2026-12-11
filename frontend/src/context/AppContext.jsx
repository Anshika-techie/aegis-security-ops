import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, clearAccessToken, getAccessToken, setAccessToken } from '../lib/api';

const PREFS_KEY = 'aegis.prefs';

const AppContext = createContext(null);

function readJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage can be unavailable in private mode; demo state simply resets */
  }
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [range, setRange] = useState('30d');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => readJson(PREFS_KEY, {}).sidebarCollapsed ?? false,
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [reviews, setReviews] = useState({});
  const toastId = useRef(0);

  useEffect(() => {
    writeJson(PREFS_KEY, { sidebarCollapsed });
  }, [sidebarCollapsed]);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      if (!getAccessToken()) {
        setAuthReady(true);
        return;
      }
      try {
        const result = await apiRequest('/auth/me');
        if (active) {
          setUser(result.user);
          setAuthError('');
        }
      } catch (error) {
        if (active && error.status === 401) clearAccessToken();
        else if (active) setAuthError(error.message);
      } finally {
        if (active) setAuthReady(true);
      }
    };
    const handleExpiredSession = () => {
      clearAccessToken();
      setUser(null);
      setAuthError('Your session has expired. Please sign in again.');
    };
    window.addEventListener('aegis:auth-expired', handleExpiredSession);
    restoreSession();
    return () => {
      active = false;
      window.removeEventListener('aegis:auth-expired', handleExpiredSession);
    };
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback(
    (message, tone = 'success') => {
      toastId.current += 1;
      const id = toastId.current;
      setToasts((current) => [...current.slice(-2), { id, message, tone }]);
      window.setTimeout(() => dismissToast(id), 4200);
    },
    [dismissToast],
  );

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setNotifications([]);
      return () => { active = false; };
    }
    apiRequest('/security/events?limit=5')
      .then((result) => {
        if (!active) return;
        const prefix = user.role === 'admin' ? '/admin' : '';
        setNotifications((current) => {
          const readIds = new Set(current.filter((item) => item.read).map((item) => item.id));
          return (result.events ?? []).map((event) => ({
            id: event.id,
            title: event.attackName,
            body: `${event.sourceIp} · ${event.endpoint} · ${event.status}`,
            severity: event.severity,
            time: event.timestamp,
            to: `${prefix}/events`,
            read: readIds.has(event.id),
          }));
        });
      })
      .catch((error) => {
        if (active) pushToast(`Unable to load security notifications: ${error.message}`, 'error');
      });
    return () => { active = false; };
  }, [user?.id, user?.role, pushToast]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    apiRequest('/auth/settings')
      .then((result) => {
        const savedRange = result.settings?.defaults?.range;
        if (active && ['24h', '7d', '30d', '90d'].includes(savedRange)) {
          setRange(savedRange);
        }
      })
      .catch((error) => {
        if (active) pushToast(`Unable to load saved preferences: ${error.message}`, 'error');
      });
    return () => {
      active = false;
    };
  }, [user?.id, pushToast]);

  useEffect(() => {
    const handleBlockedRequest = (event) => {
      const attackType = event.detail?.attackType?.replaceAll('_', ' ') ?? 'suspicious input';
      pushToast(`Request blocked: ${attackType} detected.`, 'error');
    };
    window.addEventListener('aegis:request-blocked', handleBlockedRequest);
    return () => window.removeEventListener('aegis:request-blocked', handleBlockedRequest);
  }, [pushToast]);

  const login = useCallback(async (email, password) => {
    try {
      const result = await apiRequest('/auth/login', {
        method: 'POST',
        authenticated: false,
        body: { email, password },
      });
      setAccessToken(result.access_token);
      setUser(result.user);
      setAuthError('');
      return { ok: true, user: result.user };
    } catch (error) {
      return { ok: false, message: error.message, attackType: error.attackType };
    }
  }, []);

  const register = useCallback(async ({ name, email, password }) => {
    try {
      const result = await apiRequest('/auth/register', {
        method: 'POST',
        authenticated: false,
        body: { name, email, password },
      });
      setAccessToken(result.access_token);
      setUser(result.user);
      setAuthError('');
      return { ok: true, user: result.user };
    } catch (error) {
      return { ok: false, message: error.message, attackType: error.attackType };
    }
  }, []);

  const logout = useCallback(() => {
    clearAccessToken();
    setUser(null);
    setAuthError('');
    setMobileNavOpen(false);
  }, []);

  const updateUser = useCallback(async (patch) => {
    try {
      const result = await apiRequest('/auth/me', { method: 'PATCH', body: patch });
      setUser(result.user);
      return { ok: true, user: result.user };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  }, []);

  const markNotificationRead = useCallback((id) => {
    setNotifications((current) =>
      current.map((item) => (item.id === id ? { ...item, read: true } : item)),
    );
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((current) => current.map((item) => ({ ...item, read: true })));
  }, []);

  const toggleReview = useCallback((id, reviewed = true) => {
    setReviews((current) => ({ ...current, [id]: reviewed }));
  }, []);

  const value = useMemo(
    () => ({
      user,
      authReady,
      authError,
      isAdmin: user?.role === 'admin',
      range,
      setRange,
      sidebarCollapsed,
      setSidebarCollapsed,
      mobileNavOpen,
      setMobileNavOpen,
      notifications,
      unreadCount: notifications.filter((item) => !item.read).length,
      markNotificationRead,
      markAllNotificationsRead,
      toasts,
      pushToast,
      dismissToast,
      reviews,
      toggleReview,
      login,
      register,
      logout,
      updateUser,
    }),
    [
      user,
      authReady,
      authError,
      range,
      sidebarCollapsed,
      mobileNavOpen,
      notifications,
      toasts,
      reviews,
      login,
      register,
      logout,
      updateUser,
      markNotificationRead,
      markAllNotificationsRead,
      pushToast,
      dismissToast,
      toggleReview,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}
