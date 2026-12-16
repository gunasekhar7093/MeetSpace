import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  Link2,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { Card } from '../components/common/Card';
import { Input } from '../components/common/Input';
import { Button } from '../components/common/Button';
import { Avatar } from '../components/common/Avatar';
import { Badge } from '../components/common/Badge';
import { useAuth, useMeetings, useToast } from '../hooks/useAppContext';
import { meetingService } from '../services/meetingService';
import { parseMeetingInput, validateMeetingInput } from '../utils/validators';
import { formatMeetingDate, formatMeetingTime } from '../utils/formatters';
import './pages.css';

function classifyMediaError(err, deviceLabel = 'camera or microphone') {
  const name = err?.name || '';
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  ) {
    return `Permission denied for ${deviceLabel}. Allow access in your browser site settings, or join with the device turned off.`;
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError'
  ) {
    return `No ${deviceLabel} was found on this device. Connect a device or join with it turned off.`;
  }
  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    name === 'AbortError'
  ) {
    return `Your ${deviceLabel} is currently unavailable or in use by another application.`;
  }
  return err?.message || `Unable to access ${deviceLabel}.`;
}

function stopMediaTrack(trackRef) {
  if (trackRef.current) {
    try {
      trackRef.current.stop();
    } catch {
      // Ignore track stop errors
    }
    trackRef.current = null;
  }
}

async function acquireTrack(kind, deviceId) {
  const constraint = deviceId ? { deviceId: { exact: deviceId } } : true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia(
      kind === 'video' ? { video: constraint } : { audio: constraint }
    );
    return kind === 'video' ? stream.getVideoTracks()[0] : stream.getAudioTracks()[0];
  } catch (err) {
    if (err?.name === 'OverconstrainedError' && deviceId) {
      const fallbackStream = await navigator.mediaDevices.getUserMedia(
        kind === 'video' ? { video: true } : { audio: true }
      );
      return kind === 'video'
        ? fallbackStream.getVideoTracks()[0]
        : fallbackStream.getAudioTracks()[0];
    }
    throw err;
  }
}

export function JoinMeetingPage() {
  const { user } = useAuth();
  const { upcomingMeetings, syncMeetingInList } = useMeetings();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { meetingId: paramMeetingId } = useParams();
  const [searchParams] = useSearchParams();

  const mediaDevicesSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const enumerateSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.enumerateDevices);

  const rawInviteParam = paramMeetingId || searchParams.get('meetingId') || '';
  let decodedInviteParam = rawInviteParam;
  if (rawInviteParam) {
    try {
      decodedInviteParam = decodeURIComponent(rawInviteParam);
    } catch {
      decodedInviteParam = rawInviteParam;
    }
  }
  const parsedRouteId = decodedInviteParam ? parseMeetingInput(decodedInviteParam) : null;

  const [prevRouteInvite, setPrevRouteInvite] = useState(decodedInviteParam);
  const [meetingInput, setMeetingInput] = useState(() => parsedRouteId || decodedInviteParam);
  const [displayName, setDisplayName] = useState(user?.fullName || '');
  const [error, setError] = useState(() =>
    decodedInviteParam ? validateMeetingInput(decodedInviteParam) : ''
  );
  const [apiError, setApiError] = useState('');
  const [infoNotice, setInfoNotice] = useState('');
  const [previewInfo, setPreviewInfo] = useState(null);
  const [checkingDetails, setCheckingDetails] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  if (decodedInviteParam !== prevRouteInvite) {
    setPrevRouteInvite(decodedInviteParam);
    setMeetingInput(parsedRouteId || decodedInviteParam);
    setError(decodedInviteParam ? validateMeetingInput(decodedInviteParam) : '');
    setApiError('');
    setInfoNotice('');
    setPreviewInfo(null);
  }

  const [micEnabled, setMicEnabled] = useState(mediaDevicesSupported);
  const [cameraEnabled, setCameraEnabled] = useState(mediaDevicesSupported);
  const [hasLiveVideo, setHasLiveVideo] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [audioInputs, setAudioInputs] = useState([]);
  const [videoInputs, setVideoInputs] = useState([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [mediaNotice, setMediaNotice] = useState(
    mediaDevicesSupported
      ? ''
      : 'Media device preview is not supported in this browser environment.'
  );

  const previewVideoRef = useRef(null);
  const videoTrackRef = useRef(null);
  const audioTrackRef = useRef(null);
  const isMountedRef = useRef(true);
  const joiningRef = useRef(false);
  const previewActiveRef = useRef(true);

  const syncVideoPreview = useCallback(() => {
    const videoEl = previewVideoRef.current;
    if (!videoEl) return;
    if (videoTrackRef.current && videoTrackRef.current.readyState === 'live') {
      videoEl.srcObject = new MediaStream([videoTrackRef.current]);
      setHasLiveVideo(true);
    } else {
      videoEl.srcObject = null;
      setHasLiveVideo(false);
    }
  }, []);

  const stopAllPreviewTracks = useCallback(() => {
    previewActiveRef.current = false;
    stopMediaTrack(videoTrackRef);
    stopMediaTrack(audioTrackRef);
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setHasLiveVideo(false);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!enumerateSupported) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (!isMountedRef.current) return;

      const mics = devices.filter((d) => d.kind === 'audioinput');
      const cams = devices.filter((d) => d.kind === 'videoinput');
      setAudioInputs(mics);
      setVideoInputs(cams);

      const activeAudioId = audioTrackRef.current?.getSettings?.().deviceId;
      const activeVideoId = videoTrackRef.current?.getSettings?.().deviceId;

      setSelectedMicId((prev) => {
        if (prev && mics.some((m) => m.deviceId === prev)) return prev;
        if (activeAudioId && mics.some((m) => m.deviceId === activeAudioId)) return activeAudioId;
        return mics.find((m) => m.deviceId)?.deviceId || '';
      });

      setSelectedCameraId((prev) => {
        if (prev && cams.some((c) => c.deviceId === prev)) return prev;
        if (activeVideoId && cams.some((c) => c.deviceId === activeVideoId)) return activeVideoId;
        return cams.find((c) => c.deviceId)?.deviceId || '';
      });
    } catch {
      // Ignore device enumeration errors
    }
  }, [enumerateSupported]);

  // Initialize pre-join camera & microphone preview once on mount
  useEffect(() => {
    isMountedRef.current = true;
    previewActiveRef.current = true;

    async function initPreview() {
      if (!mediaDevicesSupported) return;
      setCameraLoading(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: true,
        });
        if (!isMountedRef.current || !previewActiveRef.current || joiningRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        videoTrackRef.current = stream.getVideoTracks()[0] || null;
        audioTrackRef.current = stream.getAudioTracks()[0] || null;
        setCameraEnabled(Boolean(videoTrackRef.current));
        setMicEnabled(Boolean(audioTrackRef.current));
        syncVideoPreview();
        await refreshDevices();
      } catch {
        if (!isMountedRef.current || !previewActiveRef.current || joiningRef.current) return;
        const notices = [];

        try {
          const vTrack = await acquireTrack('video', '');
          if (!isMountedRef.current || !previewActiveRef.current || joiningRef.current) {
            vTrack?.stop();
            return;
          }
          videoTrackRef.current = vTrack || null;
          setCameraEnabled(Boolean(vTrack));
          syncVideoPreview();
        } catch (vErr) {
          setCameraEnabled(false);
          setHasLiveVideo(false);
          notices.push(classifyMediaError(vErr, 'camera'));
        }

        try {
          const aTrack = await acquireTrack('audio', '');
          if (!isMountedRef.current || !previewActiveRef.current || joiningRef.current) {
            aTrack?.stop();
            return;
          }
          audioTrackRef.current = aTrack || null;
          setMicEnabled(Boolean(aTrack));
        } catch (aErr) {
          setMicEnabled(false);
          notices.push(classifyMediaError(aErr, 'microphone'));
        }

        if (notices.length > 0 && isMountedRef.current) {
          setMediaNotice(notices.join(' '));
        }
        await refreshDevices();
      } finally {
        if (isMountedRef.current) {
          setCameraLoading(false);
        }
      }
    }

    initPreview();

    const handleDeviceChange = () => {
      refreshDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

    return () => {
      isMountedRef.current = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      stopAllPreviewTracks();
    };
  }, [mediaDevicesSupported, refreshDevices, stopAllPreviewTracks, syncVideoPreview]);

  const handleLookupDetails = useCallback(async (rawValue) => {
    const validationErr = validateMeetingInput(rawValue);
    if (validationErr) {
      setError(validationErr);
      setPreviewInfo(null);
      setInfoNotice('');
      return;
    }

    const meetingId = parseMeetingInput(rawValue);
    setCheckingDetails(true);
    setApiError('');
    setInfoNotice('');
    try {
      const meeting = await meetingService.getMeetingDetails(meetingId);
      if (isMountedRef.current) {
        setPreviewInfo(meeting);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setPreviewInfo(null);
      // 403 is expected if the user has not joined yet; let Join Meeting handle membership
      if (err.status === 403) {
        setInfoNotice(
          `Meeting ${meetingId} is ready. Configure your devices and click Join Meeting to enter.`
        );
      } else {
        setApiError(err.message || 'Unable to retrieve meeting details.');
      }
    } finally {
      if (isMountedRef.current) {
        setCheckingDetails(false);
      }
    }
  }, []);

  // Fetch meeting info automatically when arriving with a valid invitation Meeting ID
  useEffect(() => {
    if (!parsedRouteId) return undefined;
    let active = true;

    async function fetchInviteDetails() {
      try {
        const meeting = await meetingService.getMeetingDetails(parsedRouteId);
        if (active && isMountedRef.current) {
          setPreviewInfo(meeting);
          setApiError('');
          setInfoNotice('');
        }
      } catch (err) {
        if (!active || !isMountedRef.current) return;
        setPreviewInfo(null);
        if (err.status === 403) {
          setInfoNotice(
            `Meeting ${parsedRouteId} is ready. Configure your devices and click Join Meeting to enter.`
          );
        } else {
          setApiError(err.message || 'Unable to retrieve meeting details.');
        }
      }
    }

    fetchInviteDetails();
    return () => {
      active = false;
    };
  }, [parsedRouteId]);

  const handleToggleMic = async () => {
    if (micEnabled) {
      stopMediaTrack(audioTrackRef);
      setMicEnabled(false);
      return;
    }

    if (!mediaDevicesSupported) {
      setMediaNotice('Microphone preview is not supported in this browser.');
      return;
    }

    try {
      const track = await acquireTrack('audio', selectedMicId);
      if (!isMountedRef.current || joiningRef.current) {
        track?.stop();
        return;
      }
      audioTrackRef.current = track || null;
      setMicEnabled(Boolean(track));
      setMediaNotice('');
      await refreshDevices();
    } catch (err) {
      const msg = classifyMediaError(err, 'microphone');
      setMicEnabled(false);
      setMediaNotice(msg);
      showToast(msg, 'error');
    }
  };

  const handleToggleCamera = async () => {
    if (cameraEnabled) {
      stopMediaTrack(videoTrackRef);
      syncVideoPreview();
      setCameraEnabled(false);
      return;
    }

    if (!mediaDevicesSupported) {
      setMediaNotice('Camera preview is not supported in this browser.');
      return;
    }

    setCameraLoading(true);
    try {
      const track = await acquireTrack('video', selectedCameraId);
      if (!isMountedRef.current || joiningRef.current) {
        track?.stop();
        return;
      }
      videoTrackRef.current = track || null;
      syncVideoPreview();
      setCameraEnabled(Boolean(track));
      setMediaNotice('');
      await refreshDevices();
    } catch (err) {
      const msg = classifyMediaError(err, 'camera');
      setCameraEnabled(false);
      syncVideoPreview();
      setMediaNotice(msg);
      showToast(msg, 'error');
    } finally {
      if (isMountedRef.current) {
        setCameraLoading(false);
      }
    }
  };

  const handleMicDeviceChange = async (nextDeviceId) => {
    setSelectedMicId(nextDeviceId);
    if (!micEnabled || !mediaDevicesSupported) return;

    stopMediaTrack(audioTrackRef);
    try {
      const track = await acquireTrack('audio', nextDeviceId);
      if (!isMountedRef.current || joiningRef.current) {
        track?.stop();
        return;
      }
      audioTrackRef.current = track || null;
      setMediaNotice('');
    } catch (err) {
      const msg = classifyMediaError(err, 'microphone');
      setMicEnabled(false);
      setMediaNotice(msg);
      showToast(msg, 'error');
    }
  };

  const handleCameraDeviceChange = async (nextDeviceId) => {
    setSelectedCameraId(nextDeviceId);
    if (!cameraEnabled || !mediaDevicesSupported) return;

    stopMediaTrack(videoTrackRef);
    syncVideoPreview();
    setCameraLoading(true);
    try {
      const track = await acquireTrack('video', nextDeviceId);
      if (!isMountedRef.current || joiningRef.current) {
        track?.stop();
        return;
      }
      videoTrackRef.current = track || null;
      syncVideoPreview();
      setMediaNotice('');
    } catch (err) {
      const msg = classifyMediaError(err, 'camera');
      setCameraEnabled(false);
      syncVideoPreview();
      setMediaNotice(msg);
      showToast(msg, 'error');
    } finally {
      if (isMountedRef.current) {
        setCameraLoading(false);
      }
    }
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    if (joiningRef.current || isJoining) return;

    const validationErr = validateMeetingInput(meetingInput);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    const meetingId = parseMeetingInput(meetingInput);
    joiningRef.current = true;
    setIsJoining(true);
    setApiError('');

    try {
      const joinData = await meetingService.joinMeeting(meetingId);
      if (joinData?.meeting) {
        syncMeetingInList(joinData.meeting);
      }
      // Release pre-join hardware tracks before transitioning so LiveKit acquires cleanly without duplicates
      stopAllPreviewTracks();
      showToast(`Joined meeting ${meetingId}.`, 'success');
      navigate(`/room/${meetingId}`, {
        state: {
          fromPrejoin: true,
          preloadedMeeting: joinData?.meeting,
          initialMicOn: micEnabled,
          initialCameraOn: cameraEnabled,
          selectedMicId: selectedMicId || undefined,
          selectedCameraId: selectedCameraId || undefined,
          displayName: displayName.trim() || user?.fullName,
        },
      });
    } catch (err) {
      joiningRef.current = false;
      if (isMountedRef.current) {
        setIsJoining(false);
        setApiError(err.message || 'Unable to join meeting.');
      }
      showToast(err.message || 'Unable to join meeting.', 'error');
    }
  };

  const showLiveVideo = cameraEnabled && hasLiveVideo;

  return (
    <DashboardLayout>
      <div className="ms-page-header">
        <div>
          <h1>{rawInviteParam ? 'Ready to Join?' : 'Join a Meeting'}</h1>
          <p>
            Configure your camera and microphone before connecting to the meeting room.
          </p>
        </div>
      </div>

      <div className="ms-two-col">
        <Card>
          <div className="ms-prejoin-stage">
            <video
              ref={previewVideoRef}
              autoPlay
              playsInline
              muted
              className="ms-prejoin-video"
              style={{ display: showLiveVideo ? 'block' : 'none' }}
            />

            {!showLiveVideo && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 10,
                  padding: '0 20px',
                  textAlign: 'center',
                }}
              >
                <Avatar
                  name={displayName || user?.fullName || 'User'}
                  color={user?.avatarColor || '#1a73e8'}
                  size="xl"
                />
                <span
                  style={{
                    fontSize: 13.5,
                    color: '#cbd5e1',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {cameraLoading ? (
                    'Starting camera preview...'
                  ) : (
                    <>
                      <VideoOff size={15} /> Camera is turned off
                    </>
                  )}
                </span>
              </div>
            )}

            <div className="ms-prejoin-controls">
              <button
                type="button"
                className={`ms-circle-ctrl ${!micEnabled ? 'ms-circle-ctrl--off' : ''}`}
                onClick={handleToggleMic}
                aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                title={micEnabled ? 'Microphone On' : 'Microphone Muted'}
              >
                {micEnabled ? <Mic size={19} /> : <MicOff size={19} />}
              </button>
              <button
                type="button"
                className={`ms-circle-ctrl ${!cameraEnabled ? 'ms-circle-ctrl--off' : ''}`}
                onClick={handleToggleCamera}
                aria-label={cameraEnabled ? 'Turn off camera' : 'Turn on camera'}
                title={cameraEnabled ? 'Camera On' : 'Camera Off'}
              >
                {cameraEnabled ? <Video size={19} /> : <VideoOff size={19} />}
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 13.5,
              color: 'var(--text-secondary)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={15} color="var(--color-secondary)" />
              Mic: {micEnabled ? 'On' : 'Muted'} · Camera: {cameraEnabled ? 'On' : 'Off'}
            </span>
            <span>Pre-join check</span>
          </div>

          {mediaNotice && (
            <div className="ms-prejoin-alert" role="status">
              <AlertTriangle size={16} color="#d97706" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{mediaNotice}</span>
            </div>
          )}

          {enumerateSupported && (
            <div className="ms-prejoin-devices">
              <div className="ms-field">
                <label
                  htmlFor="prejoinMicSelect"
                  className="ms-field__label"
                  style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <Mic size={14} /> Microphone
                </label>
                <select
                  id="prejoinMicSelect"
                  className="ms-select"
                  value={selectedMicId}
                  onChange={(e) => handleMicDeviceChange(e.target.value)}
                  disabled={audioInputs.length === 0}
                >
                  {audioInputs.length === 0 ? (
                    <option value="">No microphone available</option>
                  ) : (
                    audioInputs.map((mic, idx) => (
                      <option key={mic.deviceId || `mic-${idx}`} value={mic.deviceId}>
                        {mic.label || `Microphone ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="ms-field">
                <label
                  htmlFor="prejoinCameraSelect"
                  className="ms-field__label"
                  style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <Video size={14} /> Camera
                </label>
                <select
                  id="prejoinCameraSelect"
                  className="ms-select"
                  value={selectedCameraId}
                  onChange={(e) => handleCameraDeviceChange(e.target.value)}
                  disabled={videoInputs.length === 0}
                >
                  {videoInputs.length === 0 ? (
                    <option value="">No camera available</option>
                  ) : (
                    videoInputs.map((cam, idx) => (
                      <option key={cam.deviceId || `cam-${idx}`} value={cam.deviceId}>
                        {cam.label || `Camera ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
          )}
        </Card>

        <Card>
          <form
            onSubmit={handleJoin}
            style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
            noValidate
          >
            <h2 style={{ fontSize: 19 }}>Meeting Details</h2>

            {apiError && (
              <div
                role="alert"
                style={{
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--color-danger-light)',
                  color: 'var(--color-danger)',
                  fontSize: 13.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{apiError}</span>
              </div>
            )}

            {infoNotice && !apiError && !previewInfo && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-secondary)',
                  fontSize: 13.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <Info size={16} color="var(--color-primary)" style={{ flexShrink: 0 }} />
                <span>{infoNotice}</span>
              </div>
            )}

            <Input
              label="Meeting ID or Meeting Link"
              name="meetingInput"
              placeholder="e.g., abc-defg-hij or http://localhost:5173/room/abc-defg-hij"
              value={meetingInput}
              onChange={(e) => {
                setMeetingInput(e.target.value);
                if (error) setError('');
                if (apiError) setApiError('');
                if (infoNotice) setInfoNotice('');
                setPreviewInfo(null);
              }}
              error={error}
              leftIcon={<Link2 size={16} />}
            />

            <Input
              label="Display Name in Meeting"
              name="displayName"
              placeholder="Your name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />

            {previewInfo && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-color)',
                  fontSize: 13.5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <strong>{previewInfo.title}</strong>
                  <Badge variant={previewInfo.status === 'active' ? 'success' : 'primary'}>
                    {previewInfo.status}
                  </Badge>
                </div>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>
                  Host: {previewInfo.host?.name}
                  {previewInfo.scheduledAt &&
                    ` · ${formatMeetingDate(previewInfo.scheduledAt)} ${formatMeetingTime(
                      previewInfo.scheduledAt
                    )}`}
                </span>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleLookupDetails(meetingInput)}
                loading={checkingDetails}
                disabled={isJoining}
              >
                Check Info
              </Button>
              <Button type="submit" size="lg" fullWidth loading={isJoining} disabled={isJoining}>
                <span>Join Meeting</span>
                <ArrowRight size={17} />
              </Button>
            </div>
          </form>

          {upcomingMeetings.length > 0 && (
            <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border-color)' }}>
              <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 10 }}>
                Quick Fill from Your Upcoming / Active Meetings:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {upcomingMeetings.slice(0, 3).map((m) => (
                  <button
                    key={m._id || m.meetingId}
                    type="button"
                    onClick={() => {
                      setMeetingInput(m.meetingId);
                      setError('');
                      setApiError('');
                      setInfoNotice('');
                      setPreviewInfo(m);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-app)',
                      textAlign: 'left',
                      fontSize: 13,
                    }}
                  >
                    <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                      {m.title}
                    </span>
                    <span className="ms-code-chip">{m.meetingId}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    </DashboardLayout>
  );
}
