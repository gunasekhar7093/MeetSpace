import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  User,
  Mail,
  ShieldCheck,
  Calendar,
  Settings,
  RefreshCw,
  LogOut,
  Info,
} from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { Card } from '../components/common/Card';
import { Avatar } from '../components/common/Avatar';
import { Input } from '../components/common/Input';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { useAuth, useToast } from '../hooks/useAppContext';
import { formatMeetingDate } from '../utils/formatters';
import './pages.css';

export function ProfilePage() {
  const { user, refreshProfile, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const displayName = user?.fullName || user?.name || 'User';
  const [showEditPreview, setShowEditPreview] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [previewDraft, setPreviewDraft] = useState({
    name: user?.fullName || user?.name || '',
    email: user?.email || '',
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const updated = await refreshProfile();
      setPreviewDraft({
        name: updated?.fullName || updated?.name || '',
        email: updated?.email || '',
      });
      showToast('Profile synced from /api/auth/me.', 'success');
    } catch (err) {
      showToast(err.message || 'Unable to refresh profile.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      showToast('Signed out of MeetSpace.', 'info');
      navigate('/login');
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="ms-profile-page">
        <div className="ms-page-header ms-profile-top">
          <div>
            <h1>User Profile</h1>
            <p>Authenticated account details fetched from the MeetSpace backend.</p>
          </div>
          <div className="ms-profile-top__actions">
            <Button variant="outline" onClick={handleRefresh} loading={refreshing}>
              <RefreshCw size={15} />
              <span>Sync from Server</span>
            </Button>
            <Link to="/settings" className="ms-btn ms-btn--outline ms-btn--md">
              <Settings size={16} />
              <span>Settings</span>
            </Link>
            <Button
              variant="outline"
              className="ms-profile-logout-btn"
              onClick={handleLogout}
              loading={loggingOut}
            >
              <LogOut size={16} />
              <span>Logout</span>
            </Button>
          </div>
        </div>

        <Card padded={false} className="ms-profile-hero">
          <div className="ms-profile-hero__identity">
            <Avatar
              name={displayName}
              color={user?.avatarColor || '#1a73e8'}
              size="xl"
              className="ms-profile-hero__avatar"
            />
            <div className="ms-profile-hero__summary">
              <div className="ms-profile-hero__name-row">
                <h2 className="ms-profile-hero__name">{displayName}</h2>
                <div className="ms-profile-hero__badges">
                  <Badge variant="success">
                    <span className="ms-profile-status-dot" aria-hidden="true" />
                    Authenticated
                  </Badge>
                  <Badge variant="primary" className="ms-profile-role-badge">
                    {user?.role || 'user'}
                  </Badge>
                </div>
              </div>
              <p className="ms-profile-hero__email">{user?.email || '—'}</p>
            </div>
          </div>
        </Card>

        <div className="ms-profile-grid">
          <Card padded={false} className="ms-profile-card">
            <div className="ms-profile-card__header">
              <div>
                <h3 className="ms-profile-card__title">Account Information</h3>
                <p className="ms-profile-card__subtitle">
                  Verified profile details stored for your MeetSpace account.
                </p>
              </div>
            </div>

            <dl className="ms-profile-info-list">
              <div className="ms-profile-info-row">
                <dt className="ms-profile-info-label">
                  <User size={15} aria-hidden="true" />
                  <span>Full Name</span>
                </dt>
                <dd className="ms-profile-info-value">{displayName}</dd>
              </div>

              <div className="ms-profile-info-row">
                <dt className="ms-profile-info-label">
                  <Mail size={15} aria-hidden="true" />
                  <span>Email Address</span>
                </dt>
                <dd className="ms-profile-info-value">{user?.email || '—'}</dd>
              </div>

              <div className="ms-profile-info-row">
                <dt className="ms-profile-info-label">
                  <ShieldCheck size={15} aria-hidden="true" />
                  <span>Email Verification</span>
                </dt>
                <dd className="ms-profile-info-value">
                  <Badge variant={user?.isEmailVerified ? 'success' : 'warning'}>
                    {user?.isEmailVerified ? 'Verified' : 'Pending verification'}
                  </Badge>
                </dd>
              </div>

              {user?.createdAt && (
                <div className="ms-profile-info-row">
                  <dt className="ms-profile-info-label">
                    <Calendar size={15} aria-hidden="true" />
                    <span>Account Created</span>
                  </dt>
                  <dd className="ms-profile-info-value">
                    {formatMeetingDate(user.createdAt)}
                  </dd>
                </div>
              )}
            </dl>
          </Card>

          <Card padded={false} className="ms-profile-card">
            <div className="ms-profile-card__header ms-profile-card__header--row">
              <h3 className="ms-profile-card__title">Edit Profile</h3>
              <Badge variant="neutral">Frontend UI Preview</Badge>
            </div>
            <p className="ms-profile-edit-desc">
              Profile update endpoints are not implemented in the backend yet. You can preview the editing form below without altering persisted database records.
            </p>

            {showEditPreview ? (
              <div className="ms-profile-edit-form">
                <Input
                  label="Full Name"
                  name="previewName"
                  value={previewDraft.name}
                  onChange={(e) =>
                    setPreviewDraft((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
                <Input
                  label="Email Address"
                  name="previewEmail"
                  type="email"
                  value={previewDraft.email}
                  onChange={(e) =>
                    setPreviewDraft((prev) => ({ ...prev, email: e.target.value }))
                  }
                />
                <div className="ms-profile-notice" role="note">
                  <Info size={15} aria-hidden="true" />
                  <span>Backend profile update API is pending a future phase.</span>
                </div>
                <div className="ms-profile-edit-actions">
                  <Button variant="outline" onClick={() => setShowEditPreview(false)}>
                    Close Preview
                  </Button>
                </div>
              </div>
            ) : (
              <div className="ms-profile-edit-collapsed">
                <Button variant="outline" onClick={() => setShowEditPreview(true)}>
                  Open Edit Form Preview
                </Button>
              </div>
            )}
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
