import { useEffect, useRef } from 'react';
import { MonitorUp, ShieldCheck, StopCircle } from 'lucide-react';
import { Button } from '../common/Button';
import './meeting.css';

export function ScreenShareStage({
  stream,
  presenter,
  isLocalPresenter = false,
  onStopSharing,
}) {
  const videoRef = useRef(null);
  const hasVideoTrack = Boolean(stream && stream.getVideoTracks().length > 0);
  const presenterName = presenter?.name || 'Participant';
  const isSpeaking = Boolean(presenter?.isSpeaking && !presenter?.isMuted);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (stream && hasVideoTrack) {
      if (videoEl.srcObject !== stream) {
        videoEl.srcObject = stream;
      }
      videoEl.play?.().catch(() => {});
    } else if (videoEl.srcObject) {
      videoEl.srcObject = null;
    }
  }, [stream, hasVideoTrack]);

  return (
    <div
      className={`ms-presentation-stage ${
        isSpeaking ? 'ms-presentation-stage--speaking' : ''
      }`}
      aria-label={
        isLocalPresenter
          ? 'Your shared screen presentation'
          : `${presenterName}'s shared screen presentation`
      }
    >
      <div className="ms-presentation-stage__bar">
        <div className="ms-presentation-stage__presenter">
          <span className="ms-presentation-badge">
            <MonitorUp size={14} aria-hidden="true" />
            <span>
              {isLocalPresenter
                ? 'You are presenting'
                : `${presenterName} is presenting`}
            </span>
          </span>

          {presenter?.isHost && (
            <span className="ms-tile-pill">
              <ShieldCheck size={12} color="#8ab4f8" aria-hidden="true" />
              Host
            </span>
          )}

          {isSpeaking && (
            <span className="ms-tile-pill ms-tile-pill--speaking" aria-label="Presenter speaking">
              <span className="ms-speaking-bars" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              Speaking
            </span>
          )}
        </div>

        {isLocalPresenter && onStopSharing && (
          <Button
            variant="danger"
            size="sm"
            className="ms-presentation-stop-btn"
            onClick={onStopSharing}
          >
            <StopCircle size={14} />
            <span>Stop Sharing</span>
          </Button>
        )}
      </div>

      <div className="ms-presentation-stage__viewport">
        {hasVideoTrack ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={isLocalPresenter}
            className="ms-presentation-video"
          />
        ) : (
          <div className="ms-presentation-fallback">
            <div className="ms-presentation-fallback__icon">
              <MonitorUp size={28} aria-hidden="true" />
            </div>
            <strong>
              {isLocalPresenter
                ? 'Preparing your shared screen...'
                : `${presenterName} is presenting`}
            </strong>
            <span>
              {isLocalPresenter
                ? 'Your screen share stream will appear momentarily.'
                : 'Connecting to presentation video stream...'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
