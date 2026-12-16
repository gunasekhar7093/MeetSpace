import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  Hand,
  MessageSquare,
  Users,
  Info,
  Shield,
  PhoneOff,
  Power,
} from 'lucide-react';
import './meeting.css';

export function MeetingControlsBar({
  isMuted,
  isCameraOn,
  isScreenSharing,
  isHandRaised,
  activeSidebar,
  participantCount,
  waitingCount = 0,
  unreadCount,
  isHost,
  onToggleMute,
  onToggleCamera,
  onToggleScreenShare,
  onToggleHand,
  onToggleSidebar,
  onOpenInfo,
  onOpenHostControls,
  onLeaveMeeting,
  onRequestEndMeeting,
}) {
  return (
    <footer className="ms-room-controls" aria-label="Meeting controls">
      <div className="ms-controls-group">
        <button
          type="button"
          className="ms-ctrl-btn"
          onClick={onOpenInfo}
          title="Meeting information"
        >
          <Info size={18} />
          <span className="ms-ctrl-label">Details</span>
        </button>

        {isHost && (
          <button
            type="button"
            className="ms-ctrl-btn"
            onClick={onOpenHostControls}
            title="Host controls"
          >
            <Shield size={18} />
            <span className="ms-ctrl-label">Host Controls</span>
            {waitingCount > 0 && <span className="ms-ctrl-badge">{waitingCount}</span>}
          </button>
        )}
      </div>

      <div className="ms-controls-group">
        <button
          type="button"
          className={`ms-ctrl-btn ${isMuted ? 'ms-ctrl-btn--danger' : ''}`}
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          title={isMuted ? 'Unmute' : 'Mute'}
        >
          {isMuted ? <MicOff size={18} /> : <Mic size={18} />}
          <span className="ms-ctrl-label">{isMuted ? 'Unmute' : 'Mute'}</span>
        </button>

        <button
          type="button"
          className={`ms-ctrl-btn ${!isCameraOn ? 'ms-ctrl-btn--danger' : ''}`}
          onClick={onToggleCamera}
          aria-label={isCameraOn ? 'Turn off camera' : 'Turn on camera'}
          title={isCameraOn ? 'Stop Video' : 'Start Video'}
        >
          {isCameraOn ? <Video size={18} /> : <VideoOff size={18} />}
          <span className="ms-ctrl-label">{isCameraOn ? 'Stop Video' : 'Start Video'}</span>
        </button>

        <button
          type="button"
          className={`ms-ctrl-btn ${isScreenSharing ? 'ms-ctrl-btn--active' : ''}`}
          onClick={onToggleScreenShare}
          title={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
        >
          <MonitorUp size={18} />
          <span className="ms-ctrl-label">
            {isScreenSharing ? 'Stop Share' : 'Share Screen'}
          </span>
        </button>

        <button
          type="button"
          className={`ms-ctrl-btn ${isHandRaised ? 'ms-ctrl-btn--active' : ''}`}
          onClick={onToggleHand}
          title={isHandRaised ? 'Lower hand' : 'Raise hand'}
        >
          <Hand size={18} />
          <span className="ms-ctrl-label">{isHandRaised ? 'Lower' : 'Raise Hand'}</span>
        </button>
      </div>

      <div className="ms-controls-group">
        <button
          type="button"
          className={`ms-ctrl-btn ${activeSidebar === 'participants' ? 'ms-ctrl-btn--active' : ''}`}
          onClick={() => onToggleSidebar('participants')}
          title="Participants"
          aria-label="Toggle participants panel"
        >
          <Users size={18} />
          <span className="ms-ctrl-badge">
            {isHost && waitingCount > 0
              ? `${participantCount}+${waitingCount}`
              : participantCount}
          </span>
        </button>

        <button
          type="button"
          className={`ms-ctrl-btn ${activeSidebar === 'chat' ? 'ms-ctrl-btn--active' : ''}`}
          onClick={() => onToggleSidebar('chat')}
          title="Meeting chat"
          aria-label="Toggle chat panel"
        >
          <MessageSquare size={18} />
          {unreadCount > 0 && <span className="ms-ctrl-badge">{unreadCount}</span>}
        </button>

        <button
          type="button"
          className="ms-ctrl-btn ms-ctrl-btn--danger"
          onClick={onLeaveMeeting}
          title="Leave meeting"
        >
          <PhoneOff size={18} />
          <span className="ms-ctrl-label">Leave</span>
        </button>

        {isHost && (
          <button
            type="button"
            className="ms-ctrl-btn"
            style={{ background: '#7f1d1d', color: '#fecaca' }}
            onClick={onRequestEndMeeting}
            title="End meeting for all"
          >
            <Power size={17} />
            <span className="ms-ctrl-label">End All</span>
          </button>
        )}
      </div>
    </footer>
  );
}

