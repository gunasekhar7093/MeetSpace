import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Calendar,
  History,
  ArrowRight,
  RefreshCw,
  AlertCircle,
  Loader2,
  User,
} from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { QuickJoinBar } from '../components/dashboard/QuickJoinBar';
import { MeetingCard } from '../components/dashboard/MeetingCard';
import { useAuth, useMeetings, useToast } from '../hooks/useAppContext';
import { meetingService } from '../services/meetingService';
import {
  formatDashboardDateTime,
  formatDuration,
} from '../utils/formatters';
import './pages.css';

function getMeetingStatusPriority(status) {
  if (status === 'active') return 0;
  if (status === 'scheduled') return 1;
  return 2;
}

export function DashboardPage() {
  const { user } = useAuth();
  const {
    meetings,
    recentHistory,
    loadingMeetings,
    meetingsError,
    fetchDashboardMeetings,
    createMeeting,
    cancelMeetingByCode,
    syncMeetingInList,
  } = useMeetings();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [meetingFilter, setMeetingFilter] = useState('upcoming'); // 'upcoming' | 'active' | 'hosted' | 'joined'
  const [creatingInstant, setCreatingInstant] = useState(false);

  const userId = user?.id;

  const displayedMeetings = useMemo(() => {
    const filtered = meetings.filter((m) => {
      const hostId = m.host?._id || m.host?.id || m.host;
      const isHost = Boolean(userId && hostId && String(hostId) === String(userId));

      if (meetingFilter === 'active') return m.status === 'active';
      if (meetingFilter === 'hosted') return isHost;
      if (meetingFilter === 'joined') return !isHost;
      return m.status === 'scheduled' || m.status === 'active';
    });

    return [...filtered].sort(
      (a, b) => getMeetingStatusPriority(a.status) - getMeetingStatusPriority(b.status)
    );
  }, [meetings, meetingFilter, userId]);

  const handleInstantMeeting = async () => {
    setCreatingInstant(true);
    try {
      const created = await createMeeting({
        title: `${(user?.fullName || 'My').split(' ')[0]}’s Instant Meeting`,
        isInstant: true,
      });
      showToast(`Room ${created.meetingId} is ready.`, 'success');
      navigate(`/room/${created.meetingId}`, {
        state: { preloadedMeeting: created },
      });
    } catch (err) {
      showToast(err.message || 'Unable to start instant meeting.', 'error');
    } finally {
      setCreatingInstant(false);
    }
  };

  const handleCancelMeeting = async (meeting) => {
    try {
      await cancelMeetingByCode(meeting.meetingId);
      await fetchDashboardMeetings();
      showToast(`Meeting "${meeting.title}" cancelled.`, 'info');
    } catch (err) {
      showToast(err.message || 'Could not cancel meeting.', 'error');
    }
  };

  const handleEndMeeting = async (meeting) => {
    try {
      const result = await meetingService.endMeeting(meeting.meetingId);
      if (result?.meeting) {
        syncMeetingInList(result.meeting);
      }
      await fetchDashboardMeetings();
      showToast(`Meeting "${meeting.title}" ended.`, 'info');
    } catch (err) {
      showToast(err.message || 'Could not end meeting.', 'error');
    }
  };

  return (
    <DashboardLayout mainClassName="ms-main-content--dashboard">
      <div className="ms-dash-page">
        <header className="ms-dash-welcome">
          <h1 className="ms-dash-welcome__title">Meet Space</h1>
          <p className="ms-dash-welcome__subtitle">
            Welcome to your workspace. Connect with your team and manage your meetings in one place.
          </p>
        </header>

        <section className="ms-dash-hero" aria-label="Meeting actions">
          <div className="ms-dash-hero-stack">
            <div className="ms-dash-hero-buttons">
              <Button
                variant="primary"
                size="lg"
                className="ms-dash-primary-cta"
                onClick={handleInstantMeeting}
                loading={creatingInstant}
              >
                Start Meet
              </Button>

              <Button
                variant="secondary"
                size="lg"
                className="ms-dash-secondary-cta"
                onClick={() => navigate('/create-meeting')}
              >
                Create Meet
              </Button>
            </div>

            <div className="ms-dash-hero-join">
              <QuickJoinBar />
            </div>
          </div>
        </section>

        <section className="ms-dash-columns" aria-label="Meetings overview">
          <div className="ms-dash-column">
            <div className="ms-dash-section-header">
              <div className="ms-dash-section-title-group">
                <span className="ms-dash-section-icon ms-dash-section-icon--primary" aria-hidden="true">
                  <Calendar size={18} />
                </span>
                <h2>Your Meetings</h2>
              </div>

              <div className="ms-dash-filter-controls">
                <div
                  className="ms-dash-tabs"
                  role="tablist"
                  aria-label="Filter meetings"
                >
                  {[
                    { id: 'upcoming', label: 'Upcoming' },
                    { id: 'active', label: 'Active' },
                    { id: 'hosted', label: 'Hosted' },
                    { id: 'joined', label: 'Joined' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={meetingFilter === tab.id}
                      className={`ms-dash-tab ${
                        meetingFilter === tab.id ? 'ms-dash-tab--active' : ''
                      }`}
                      onClick={() => setMeetingFilter(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="ms-dash-refresh-btn"
                  onClick={fetchDashboardMeetings}
                  disabled={loadingMeetings}
                  title="Refresh meetings"
                  aria-label="Refresh meetings"
                >
                  <RefreshCw
                    size={17}
                    className={loadingMeetings ? 'ms-dash-spin' : ''}
                  />
                </button>
              </div>
            </div>

            <div className="ms-dash-meeting-list">
              {loadingMeetings ? (
                <Card className="ms-dash-state-card">
                  <div className="ms-dash-state">
                    <span className="ms-dash-state__icon" aria-hidden="true">
                      <Loader2 size={20} className="ms-dash-spin" />
                    </span>
                    <div className="ms-dash-state__content">
                      <h3>Loading meetings...</h3>
                      <p>Fetching your upcoming and active sessions from MeetSpace.</p>
                    </div>
                  </div>
                </Card>
              ) : meetingsError ? (
                <Card className="ms-dash-state-card ms-dash-state-card--error">
                  <div className="ms-dash-state ms-dash-state--row" role="alert">
                    <div className="ms-dash-state__lead">
                      <span className="ms-dash-state__icon ms-dash-state__icon--danger" aria-hidden="true">
                        <AlertCircle size={20} />
                      </span>
                      <div className="ms-dash-state__content">
                        <h3>Unable to load meetings</h3>
                        <p>{meetingsError}</p>
                      </div>
                    </div>
                    <Button variant="outline" size="sm" onClick={fetchDashboardMeetings}>
                      Retry
                    </Button>
                  </div>
                </Card>
              ) : displayedMeetings.length > 0 ? (
                displayedMeetings.map((meeting) => (
                  <MeetingCard
                    key={meeting._id || meeting.meetingId}
                    meeting={meeting}
                    onCancelMeeting={handleCancelMeeting}
                    onEndMeeting={handleEndMeeting}
                  />
                ))
              ) : (
                <Card className="ms-dash-state-card">
                  <div className="ms-dash-state">
                    <span className="ms-dash-state__icon" aria-hidden="true">
                      <Calendar size={20} />
                    </span>
                    <div className="ms-dash-state__content">
                      <h3>No {meetingFilter} meetings</h3>
                      <p>
                        Start an instant meeting or click &ldquo;Create Meet&rdquo; to schedule one.
                      </p>
                    </div>
                  </div>
                </Card>
              )}
            </div>
          </div>

          <aside className="ms-dash-column" aria-label="Recent meetings">
            <div className="ms-dash-history-section">
              <div className="ms-dash-section-header ms-dash-section-header--history">
                <div className="ms-dash-section-title-group">
                  <h2>Recent Meetings</h2>
                </div>
                <Link to="/history" className="ms-dash-history-all-link">
                  <span>All history</span>
                  <ArrowRight size={14} />
                </Link>
              </div>

              <div className="ms-dash-history-list">
                {loadingMeetings ? (
                  <div className="ms-dash-history-state">
                    <Loader2 size={18} className="ms-dash-spin" aria-hidden="true" />
                    <span>Loading recent sessions...</span>
                  </div>
                ) : recentHistory.length > 0 ? (
                  recentHistory.map((item) => {
                    const dateVal = item.endedAt || item.startedAt || item.scheduledAt;
                    return (
                      <article
                        key={item._id || item.meetingId}
                        className="ms-dash-history-card"
                      >
                        <h3 className="ms-dash-history-card__title">{item.title}</h3>

                        <div className="ms-dash-history-card__meta">
                          <div className="ms-dash-history-card__meta-lead">
                            <span className="ms-dash-history-card__meta-item">
                              <User size={13} aria-hidden="true" />
                              <span>{item.host?.name || 'Unknown'}</span>
                            </span>
                            <span className="ms-dash-history-card__duration">
                              {formatDuration(item.durationMinutes)}
                            </span>
                          </div>
                          <span className="ms-dash-history-card__time">
                            {formatDashboardDateTime(dateVal)}
                          </span>
                        </div>
                      </article>
                    );
                  })
                ) : (
                  <div className="ms-dash-history-state ms-dash-history-state--empty">
                    <History size={20} aria-hidden="true" />
                    <p>No completed or cancelled meetings yet.</p>
                  </div>
                )}
              </div>
            </div>
          </aside>
        </section>
      </div>

    </DashboardLayout>
  );
}
