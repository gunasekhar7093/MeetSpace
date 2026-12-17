import { useState } from 'react';
import { Share2, User, Video, XCircle, PhoneOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { formatDashboardDateTime } from '../../utils/formatters';
import { buildMeetingLink, copyTextToClipboard } from '../../utils/meetingHelpers';
import { useAuth, useToast } from '../../hooks/useAppContext';

export function MeetingCard({ meeting, onCancelMeeting, onEndMeeting }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [submittingAction, setSubmittingAction] = useState(false);

  const hostName = meeting.host?.name || meeting.hostName || 'Unknown Host';
  const hostId = meeting.host?._id || meeting.host?.id || meeting.hostId;
  const isHost = Boolean(user?.id && hostId && String(hostId) === String(user.id));
  const displayDate = meeting.scheduledAt || meeting.startedAt || meeting.createdAt;
  const link = meeting.meetingLink || buildMeetingLink(meeting.meetingId);

  const handleShareLink = async () => {
    const copied = await copyTextToClipboard(link);
    if (copied) {
      showToast('Meeting link copied to clipboard.', 'success');
    } else {
      showToast(`Link: ${link}`, 'info');
    }
  };

  const handleHostLifecycleAction = async () => {
    if (submittingAction) return;
    setSubmittingAction(true);
    try {
      if (meeting.status === 'active' && onEndMeeting) {
        await onEndMeeting(meeting);
      } else if (meeting.status === 'scheduled' && onCancelMeeting) {
        await onCancelMeeting(meeting);
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const statusVariant =
    meeting.status === 'active'
      ? 'success'
      : meeting.status === 'scheduled'
      ? 'primary'
      : meeting.status === 'cancelled'
      ? 'danger'
      : 'neutral';

  const statusLabel =
    meeting.status === 'active'
      ? 'Active Now'
      : meeting.status === 'scheduled'
      ? 'Scheduled'
      : meeting.status === 'cancelled'
      ? 'Cancelled'
      : 'Ended';

  const canJoin = meeting.status === 'active' || meeting.status === 'scheduled';
  const canEnd = isHost && meeting.status === 'active' && Boolean(onEndMeeting);
  const canCancel = isHost && meeting.status === 'scheduled' && Boolean(onCancelMeeting);

  return (
    <article className="ms-dash-meeting-card">
      <div className="ms-dash-meeting-card__top">
        <div className="ms-dash-meeting-card__heading">
          <div className="ms-dash-meeting-card__title-row">
            <h3 className="ms-dash-meeting-card__title">{meeting.title}</h3>
            {isHost && <Badge variant="neutral">Host</Badge>}
          </div>
          {meeting.description && (
            <p className="ms-dash-meeting-card__desc">{meeting.description}</p>
          )}
        </div>
        <div className="ms-dash-meeting-card__status">
          <Badge variant={statusVariant}>
            {meeting.status === 'active' && (
              <span className="ms-dash-live-dot" aria-hidden="true" />
            )}
            {statusLabel}
          </Badge>
        </div>
      </div>

      <div className="ms-dash-meeting-card__meta">
        <span className="ms-dash-meeting-card__meta-item">
          <span>{formatDashboardDateTime(displayDate)}</span>
        </span>
        <span className="ms-dash-meeting-card__meta-item">
          <User size={14} aria-hidden="true" />
          <span>{hostName}</span>
        </span>
      </div>

      <div className="ms-dash-meeting-card__footer">
        <Button
          variant="outline"
          size="sm"
          className="ms-dash-action-btn ms-dash-share-btn"
          onClick={handleShareLink}
          title="Copy meeting invitation link"
        >
          <Share2 size={14} />
          <span>Share link</span>
        </Button>

        <div className="ms-dash-meeting-card__actions">
          {canEnd && (
            <Button
              variant="ghost"
              size="sm"
              className="ms-dash-action-btn ms-dash-action-btn--danger"
              onClick={handleHostLifecycleAction}
              disabled={submittingAction}
              title="End meeting for all participants"
            >
              <PhoneOff size={14} />
              <span>{submittingAction ? 'Ending...' : 'End'}</span>
            </Button>
          )}

          {canCancel && (
            <Button
              variant="ghost"
              size="sm"
              className="ms-dash-action-btn ms-dash-action-btn--danger"
              onClick={handleHostLifecycleAction}
              disabled={submittingAction}
              title="Cancel scheduled meeting"
            >
              <XCircle size={14} />
              <span>{submittingAction ? 'Cancelling...' : 'Cancel'}</span>
            </Button>
          )}

          {canJoin && (
            <Button
              variant="primary"
              size="sm"
              className="ms-dash-join-btn"
              onClick={() => navigate(`/room/${meeting.meetingId}`)}
            >
              <Video size={14} />
              <span>Join</span>
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
