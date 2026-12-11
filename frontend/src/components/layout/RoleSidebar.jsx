import { NavLink, useNavigate } from 'react-router-dom';
import { LogOut, PanelLeftClose, Shield } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { initials } from '../../lib/format';

export default function RoleSidebar({ role, navigation }) {
  const {
    user,
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileNavOpen,
    setMobileNavOpen,
    logout,
  } = useApp();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/', { replace: true });
  };
  const closeMobile = () => setMobileNavOpen(false);

  return (
    <>
      <div
        className={`sidebar-scrim ${mobileNavOpen ? 'sidebar-scrim--visible' : ''}`.trim()}
        onClick={closeMobile}
        aria-hidden="true"
      />
      <aside
        className={`sidebar ${sidebarCollapsed ? 'sidebar--collapsed' : ''} ${mobileNavOpen ? 'sidebar--open' : ''}`.trim()}
        aria-label={`${role} navigation`}
      >
        <div className="sidebar__brand">
          <span className="brand-mark" aria-hidden="true"><Shield size={17} strokeWidth={2} /></span>
          <span className="brand-text"><strong>AEGIS</strong><span>Security Operations</span></span>
          <button
            type="button"
            className="icon-btn sidebar__collapse"
            onClick={() => setSidebarCollapsed(true)}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
          >
            <PanelLeftClose size={15} />
          </button>
        </div>

        <nav className="sidebar__nav">
          {navigation.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-group__label">{group.label}</p>
              {group.items.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) => `nav-item ${isActive ? 'nav-item--active' : ''}`}
                  title={sidebarCollapsed ? label : undefined}
                  onClick={closeMobile}
                >
                  <Icon size={16} strokeWidth={1.9} className="nav-item__icon" aria-hidden="true" />
                  <span className="nav-item__label">{label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar__footer">
          <button
            type="button"
            className="sidebar-user"
            onClick={() => { navigate(`${role === 'admin' ? '/admin' : ''}/profile`); closeMobile(); }}
          >
            <span className="avatar avatar--sm">{initials(user?.name)}</span>
            <span className="sidebar-user__meta">
              <strong>{user?.name}</strong>
              <span>{role === 'admin' ? 'Administrator' : 'Security analyst'}</span>
            </span>
            <span
              className="icon-btn sidebar-user__logout"
              role="button"
              tabIndex={0}
              aria-label="Sign out"
              title="Sign out"
              onClick={(event) => {
                event.stopPropagation();
                handleLogout();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.stopPropagation();
                  handleLogout();
                }
              }}
            >
              <LogOut size={15} />
            </span>
          </button>
        </div>
      </aside>
    </>
  );
}
