import { useEffect, useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import {
  Video,
  Menu,
  X,
} from 'lucide-react';
import { Avatar } from '../components/common/Avatar';
import { useAuth } from '../hooks/useAppContext';
import './layouts.css';

export function DashboardLayout({ children, mainClassName = '', shellClassName = '' }) {
  const { user, isAuthenticated } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const formattedClock = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(now);

  return (
    <div className={`ms-app-shell ${shellClassName}`.trim()}>
      <header className="ms-topbar">
        <div className="ms-topbar__left">
          <Link to="/dashboard" className="ms-brand">
            <span className="ms-brand__icon">
              <Video size={19} />
            </span>
            <span>MeetSpace</span>
          </Link>
        </div>

        <div className="ms-topbar__right">
          <span className="ms-topbar__clock">{formattedClock}</span>

          <NavLink
            to="/profile"
            className={({ isActive }) =>
              `ms-user-pill ${isActive ? 'ms-user-pill--active' : ''}`
            }
            title="View profile"
          >
            <Avatar
              name={user?.fullName || user?.name || 'User'}
              color={user?.avatarColor || '#1a73e8'}
              size="sm"
            />
            <span>{(user?.fullName || user?.name || 'User').split(' ')[0]}</span>
          </NavLink>

          {!isAuthenticated && (
            <Link to="/login" className="ms-nav__link">
              Sign in
            </Link>
          )}

          <button
            type="button"
            className="ms-mobile-menu-btn"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>

      <div className={`ms-mobile-drawer ${mobileOpen ? 'ms-mobile-drawer--open' : ''}`}>
        <NavLink
          to="/profile"
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            `ms-nav__link ${isActive ? 'ms-nav__link--active' : ''}`
          }
        >
          <span>Profile</span>
        </NavLink>
      </div>

      <main className={`ms-main-content ${mainClassName}`.trim()}>{children}</main>
    </div>
  );
}

