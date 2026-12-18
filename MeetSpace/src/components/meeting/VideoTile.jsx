import { useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Hand,
  Pin,
  ShieldCheck,
  VideoOff,
  Loader2,
  MonitorUp,
  WifiOff,
} from 'lucide-react';
import { Avatar } from '../common/Avatar';
import './meeting.css';

function normalizeConnectionState(state) {
  if (!state || state === 'new' || state === 'connecting') return 'connecting';
  if (state === 'reconnecting' || state === 'signalReconnecting') return 'reconnecting';
  if (state === 'failed' || state === 'disconnected') return 'failed';
  if (state === 'connected') return 'connected';
  return 'connecting';
}

export function VideoTile({
  participant,
  isSelf = false,
  isPinned = false,
  compact = false,
  onTogglePin,
}) {
  const {
    name,
    isHost,
    isMuted,
    isCameraOn,
    isScreenSharing,
    isSpeaking,
    isHandRaised,
    avatarColor,
    stream,
    connectionState,
  } = participant;

  const videoRef = useRef(null);
  const hasVideoTrack = Boolean(stream && stream.getVideoTracks().length > 0);
  const showVideo = Boolean(isCameraOn && hasVideoTrack);
  const isActivelySpeaking = Boolean(isSpeaking && !isMuted);
  const normalizedConn = normalizeConnectionState(connectionState);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (showVideo && stream) {
      if (videoEl.srcObject !== stream) {
        videoEl.srcObject = stream;
      }
      videoEl.play?.().catch(() => {});
    } else if (videoEl.srcObject) {
      videoEl.srcObject = null;
    }
  }, [stream, showVideo]);

  const tileClasses = [
    'ms-video-tile',
    compact ? 'ms-video-tile--compact' : '',
    isActivelySpeaking ? 'ms-video-tile--speaking' : '',
    isPinned ? 'ms-video-tile--pinned' : '',
    isScreenSharing ? 'ms-video-tile--screenshare' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={tileClasses}
      data-speaking={isActivelySpeaking ? 'true' : 'false'}
      data-connection={normalizedConn}
    >
      {/* Real WebRTC Camera Element */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isSelf}
        className="ms-video-tile__video"
        style={{
          display: showVideo ? 'block' : 'none',
          transform: isSelf ? 'scaleX(-1)' : 'none',
        }}
      />

      {/* Fallback Avatar when Camera is Off or Stream not ready */}
      {!showVideo && (
        <div className="ms-video-tile__cam-sim">
          <Avatar
            name={name}
            color={avatarColor}
            size={compact ? 'md' : 'xl'}
            className="ms-video-tile__avatar"
          />
          {!compact && (
            <span className="ms-video-tile__cam-label">
              <VideoOff size={12} aria-hidden="true" />
              <span>Camera Off</span>
            </span>
          )}
        </div>
      )}

      {/* Top Overlay Badges */}
      <div className="ms-video-tile__top-badges">
        <div className="ms-video-tile__badge-group">
          {isScreenSharing && (
            <span
              className="ms-tile-pill ms-tile-pill--screenshare"
              title="Presenting Screen"
            >
              <MonitorUp size={12} aria-hidden="true" />
              {!compact && <span>Presenting</span>}
            </span>
          )}

          {isHost && (
            <span className="ms-tile-pill ms-tile-pill--host" title="Meeting Host">
              <ShieldCheck size={12} aria-hidden="true" />
              {!compact && <span>Host</span>}
            </span>
          )}

          {isHandRaised && (
            <span className="ms-tile-pill ms-tile-pill--hand" title="Hand Raised">
              <Hand size={12} aria-hidden="true" />
              {!compact && <span>Hand Raised</span>}
            </span>
          )}

          {normalizedConn === 'connected' ? (
            <span
              className="ms-tile-conn-dot"
              title="Connected"
              aria-label="Connection status: Connected"
            />
          ) : normalizedConn === 'connecting' ? (
            <span
              className="ms-tile-pill ms-tile-pill--conn-connecting"
              title="Connection status: Connecting"
            >
              <Loader2 size={11} className="ms-spin" aria-hidden="true" />
              <span>{compact ? 'Connecting' : 'Connecting'}</span>
            </span>
          ) : normalizedConn === 'reconnecting' ? (
            <span
              className="ms-tile-pill ms-tile-pill--conn-reconnecting"
              title="Connection status: Reconnecting"
            >
              <Loader2 size={11} className="ms-spin" aria-hidden="true" />
              <span>Reconnecting</span>
            </span>
          ) : (
            <span
              className="ms-tile-pill ms-tile-pill--conn-failed"
              title="Connection status: Connection failed"
            >
              <WifiOff size={11} aria-hidden="true" />
              <span>{compact ? 'Failed' : 'Connection failed'}</span>
            </span>
          )}
        </div>

        {onTogglePin && (
          <button
            type="button"
            className={`ms-tile-pill ms-tile-pin-btn ${
              isPinned ? 'ms-tile-pill--pinned' : ''
            }`}
            onClick={() => onTogglePin(participant.id)}
            title={isPinned ? 'Unpin participant' : 'Pin participant'}
            aria-label={isPinned ? `Unpin ${name}` : `Pin ${name}`}
          >
            <Pin size={12} aria-hidden="true" />
            {!compact && <span>{isPinned ? 'Pinned' : 'Pin'}</span>}
          </button>
        )}
      </div>

      {/* Bottom Footer Overlay */}
      <div className="ms-video-tile__footer">
        <span className="ms-tile-name" title={`${name}${isSelf ? ' (You)' : ''}`}>
          <span className="ms-tile-name__text">
            {name}
            {isSelf ? ' (You)' : ''}
          </span>
        </span>

        <div className="ms-video-tile__status-right">
          {isActivelySpeaking && (
            <span
              className="ms-tile-speaking-badge"
              title="Speaking"
              aria-label="Speaking"
            >
              <span className="ms-speaking-bars" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </span>
          )}

          <span
            className={`ms-tile-mic-status ${
              isMuted
                ? 'ms-tile-mic-status--muted'
                : isActivelySpeaking
                ? 'ms-tile-mic-status--speaking'
                : 'ms-tile-mic-status--unmuted'
            }`}
            title={
              isMuted
                ? 'Microphone Muted'
                : isActivelySpeaking
                ? 'Speaking'
                : 'Microphone On'
            }
            aria-label={isMuted ? 'Microphone muted' : 'Microphone on'}
          >
            {isMuted ? (
              <MicOff size={compact ? 12 : 14} aria-hidden="true" />
            ) : (
              <Mic size={compact ? 12 : 14} aria-hidden="true" />
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
