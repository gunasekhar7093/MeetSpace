import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Copy,
  Lock,
  ShieldCheck,
  X,
  ArrowLeft,
  RotateCcw,
  AlertCircle,
  Users,
  Clock,
  Loader2,
} from 'lucide-react';
import { VideoTile } from '../components/meeting/VideoTile';
import { ScreenShareStage } from '../components/meeting/ScreenShareStage';
import { MeetingChat } from '../components/meeting/MeetingChat';
import { ParticipantsPanel } from '../components/meeting/ParticipantsPanel';
import { MeetingControlsBar } from '../components/meeting/MeetingControlsBar';
import { MeetingInfoModal } from '../components/meeting/MeetingInfoModal';
import { HostControlsModal } from '../components/meeting/HostControlsModal';
import { Modal } from '../components/common/Modal';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { useAuth, useMeetings, useToast } from '../hooks/useAppContext';
import { meetingService } from '../services/meetingService';
import { socketService } from '../services/socketService';
import { livekitService } from '../services/livekitService';
import apiClient from '../services/apiClient';
import { formatElapsedTimer } from '../utils/formatters';
import { buildMeetingLink, copyTextToClipboard } from '../utils/meetingHelpers';
import {
  clearActiveRoomSession,
  getActiveRoomSession,
  hasActiveRoomSession,
  saveActiveRoomSession,
} from '../utils/roomSession';
import '../components/meeting/meeting.css';

function formatChatTime(isoOrStr) {
  if (!isoOrStr) {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
  }
  try {
    const d = new Date(isoOrStr);
    if (isNaN(d.getTime())) return isoOrStr;
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return isoOrStr;
  }
}

const PARTICIPANT_PALETTE = [
  '#0284c7',
  '#0d9488',
  '#7c3aed',
  '#d97706',
  '#e11d48',
  '#059669',
  '#4f46e5',
];

function getParticipantColor(name = '') {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % PARTICIPANT_PALETTE.length;
  return PARTICIPANT_PALETTE[index];
}

function getVideoGridLayoutClass(participantCount) {
  const classes = [];
  if (participantCount <= 1) {
    classes.push('ms-video-grid--count-1');
  } else if (participantCount === 2) {
    classes.push('ms-video-grid--count-2');
  } else if (participantCount === 3) {
    classes.push('ms-video-grid--count-3');
  } else if (participantCount === 4) {
    classes.push('ms-video-grid--count-4');
  } else {
    classes.push('ms-video-grid--three-col');
    classes.push(`ms-video-grid--rem-${participantCount % 3}`);
    if (participantCount <= 6) {
      classes.push('ms-video-grid--rows-2');
    } else if (participantCount <= 9) {
      classes.push('ms-video-grid--rows-3');
    } else {
      classes.push('ms-video-grid--rows-4-plus');
    }
    if (participantCount % 2 === 1) {
      classes.push('ms-video-grid--odd');
    }
  }
  return classes.join(' ');
}

export function MeetingRoomPage() {
  const { meetingId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { syncMeetingInList, fetchDashboardMeetings } = useMeetings();
  const { showToast } = useToast();

  const persistedRoomSession = getActiveRoomSession(meetingId);
  const resolvedInitialMicOn =
    location.state?.initialMicOn ?? persistedRoomSession?.initialMicOn ?? true;
  const resolvedInitialCameraOn =
    location.state?.initialCameraOn ?? persistedRoomSession?.initialCameraOn ?? true;
  const resolvedMicId =
    location.state?.selectedMicId ?? persistedRoomSession?.selectedMicId ?? undefined;
  const resolvedCameraId =
    location.state?.selectedCameraId ?? persistedRoomSession?.selectedCameraId ?? undefined;
  const resolvedDisplayName =
    location.state?.displayName ?? persistedRoomSession?.displayName ?? undefined;

  const [meeting, setMeeting] = useState(location.state?.preloadedMeeting || null);
  const [participantStatus, setParticipantStatus] = useState(
    () =>
      location.state?.initialParticipantStatus ||
      location.state?.preloadedMeeting?.myParticipationStatus ||
      'joined'
  );
  const [loadingRoom, setLoadingRoom] = useState(!location.state?.preloadedMeeting);
  const [roomError, setRoomError] = useState('');

  const [isMuted, setIsMuted] = useState(resolvedInitialMicOn === false);
  const [isCameraOn, setIsCameraOn] = useState(resolvedInitialCameraOn);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [activeScreenSharerId, setActiveScreenSharerId] = useState(null);
  const [isHandRaised, setIsHandRaised] = useState(false);

  const initialMediaRef = useRef({
    isMuted: resolvedInitialMicOn === false,
    isCameraOn: resolvedInitialCameraOn,
    isHandRaised: false,
    audioDeviceId: resolvedMicId,
    videoDeviceId: resolvedCameraId,
  });
  const isCameraOnRef = useRef(resolvedInitialCameraOn);
  useEffect(() => {
    isCameraOnRef.current = isCameraOn;
  }, [isCameraOn]);

  const [customDisplayName] = useState(resolvedDisplayName);

  const preloadedMeetingRef = useRef(location.state?.preloadedMeeting || null);
  const preloadedStatusRef = useRef(
    location.state?.initialParticipantStatus ||
      location.state?.preloadedMeeting?.myParticipationStatus ||
      'joined'
  );
  const wasActiveRefreshRef = useRef(
    Boolean(
      !location.state?.directJoin &&
        !location.state?.preloadedMeeting &&
        hasActiveRoomSession(meetingId)
    )
  );

  // Real-time participant presence and chat messages via Socket.IO
  const [realParticipants, setRealParticipants] = useState([]);
  const [waitingParticipants, setWaitingParticipants] = useState([]);
  const [localStream, setLocalStream] = useState(null);
  const [localScreenStream, setLocalScreenStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [remoteScreenStreams, setRemoteScreenStreams] = useState({});
  const [peerConnectionStates, setPeerConnectionStates] = useState({});
  const [roomConnectionState, setRoomConnectionState] = useState('connecting');
  const [activeSpeakerIds, setActiveSpeakerIds] = useState([]);
  const [localIsSpeaking, setLocalIsSpeaking] = useState(false);
  const [messages, setMessages] = useState([]);
  const [activeSidebar, setActiveSidebar] = useState(null); // 'chat' | 'participants' | null
  const [unreadCount, setUnreadCount] = useState(0);
  const [pinnedId, setPinnedId] = useState(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showHostModal, setShowHostModal] = useState(false);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [confirmRemoveTarget, setConfirmRemoveTarget] = useState(null);
  const [updatingSettingKey, setUpdatingSettingKey] = useState(null);
  const [mutingUserId, setMutingUserId] = useState(null);
  const [mutingAll, setMutingAll] = useState(false);
  const [removingUserId, setRemovingUserId] = useState(null);
  const [waitingActionUserId, setWaitingActionUserId] = useState(null);
  const [submittingLeaveOrEnd, setSubmittingLeaveOrEnd] = useState(false);
  const [exitState, setExitState] = useState(null); // null | 'left' | 'ended'
  const [endedSummary, setEndedSummary] = useState(null);

  const activeSidebarRef = useRef(activeSidebar);
  useEffect(() => {
    activeSidebarRef.current = activeSidebar;
  }, [activeSidebar]);

  const isScreenSharingRef = useRef(isScreenSharing);
  useEffect(() => {
    isScreenSharingRef.current = isScreenSharing;
  }, [isScreenSharing]);

  const screenShareAttemptRef = useRef(0);

  const loadAndJoinMeeting = useCallback(async () => {
    if (!meetingId) {
      setRoomError('No Meeting ID provided in the URL.');
      setLoadingRoom(false);
      return;
    }

    setLoadingRoom(true);
    setRoomError('');
    try {
      const joinData = await meetingService.joinMeeting(meetingId);
      let loadedMeeting = joinData?.meeting || null;
      if (!loadedMeeting) {
        loadedMeeting = await meetingService.getMeetingDetails(meetingId);
      }
      const nextStatus =
        joinData?.participant?.status ||
        loadedMeeting?.myParticipationStatus ||
        'joined';
      setParticipantStatus(nextStatus);
      setMeeting(loadedMeeting);
      syncMeetingInList(loadedMeeting);
    } catch (err) {
      setRoomError(err.message || 'Unable to enter this meeting room.');
    } finally {
      setLoadingRoom(false);
    }
  }, [meetingId, syncMeetingInList]);

  useEffect(() => {
    let active = true;

    async function connectRoom() {
      if (!meetingId) {
        if (active) {
          setRoomError('No Meeting ID provided in the URL.');
          setLoadingRoom(false);
        }
        return;
      }

      if (preloadedMeetingRef.current) {
        if (active) {
          setMeeting(preloadedMeetingRef.current);
          setParticipantStatus(preloadedStatusRef.current || 'joined');
          setRoomError('');
          setLoadingRoom(false);
        }
        return;
      }

      try {
        let loadedMeeting = null;
        let nextStatus = 'joined';
        if (wasActiveRefreshRef.current) {
          loadedMeeting = await meetingService.getMeetingDetails(meetingId);
          if (
            !loadedMeeting ||
            loadedMeeting.status === 'ended' ||
            loadedMeeting.status === 'cancelled'
          ) {
            clearActiveRoomSession(meetingId);
            if (active) {
              setRoomError(
                loadedMeeting?.status === 'cancelled'
                  ? 'This meeting was cancelled by the host.'
                  : 'This meeting has already ended.'
              );
            }
            return;
          }
          nextStatus = loadedMeeting.myParticipationStatus || 'joined';
        } else {
          const joinData = await meetingService.joinMeeting(meetingId);
          loadedMeeting = joinData?.meeting || null;
          if (!loadedMeeting) {
            loadedMeeting = await meetingService.getMeetingDetails(meetingId);
          }
          nextStatus =
            joinData?.participant?.status ||
            loadedMeeting?.myParticipationStatus ||
            'joined';
        }
        if (active) {
          setParticipantStatus(nextStatus);
          setMeeting(loadedMeeting);
          setRoomError('');
          syncMeetingInList(loadedMeeting);
        }
      } catch (err) {
        clearActiveRoomSession(meetingId);
        if (active) {
          setRoomError(err.message || 'Unable to enter this meeting room.');
        }
      } finally {
        if (active) {
          setLoadingRoom(false);
        }
      }
    }

    connectRoom();
    return () => {
      active = false;
    };
  }, [meetingId, syncMeetingInList]);

  useEffect(() => {
    if (
      !meetingId ||
      roomError ||
      exitState === 'ended' ||
      participantStatus === 'rejected' ||
      participantStatus === 'removed'
    ) {
      return undefined;
    }

    saveActiveRoomSession(meetingId, {
      initialMicOn: !initialMediaRef.current.isMuted,
      initialCameraOn: initialMediaRef.current.isCameraOn,
      selectedMicId: initialMediaRef.current.audioDeviceId,
      selectedCameraId: initialMediaRef.current.videoDeviceId,
      displayName: customDisplayName,
    });

    if (location.state) {
      navigate(location.pathname + location.search, { replace: true, state: null });
    }

    return () => {
      clearActiveRoomSession(meetingId);
    };
  }, [
    meetingId,
    roomError,
    exitState,
    participantStatus,
    customDisplayName,
    location.pathname,
    location.search,
    location.state,
    navigate,
  ]);

  useEffect(() => {
    if (loadingRoom || roomError || exitState || participantStatus !== 'joined') {
      return undefined;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [loadingRoom, roomError, exitState, participantStatus]);

  const hostId = meeting?.host?._id || meeting?.host?.id || meeting?.host;
  const isCurrentUserHost = Boolean(
    user?.id && hostId && String(hostId) === String(user.id)
  );
  const displayName =
    customDisplayName || user?.fullName || user?.name || 'Participant';
  const meetingTitle = meeting?.title || 'MeetSpace Collaboration Room';
  const hostName = meeting?.host?.name || 'Host';

  const backendActiveCount = useMemo(() => {
    if (!meeting?.participants) return 1;
    return meeting.participants.filter((p) => p.status === 'joined').length;
  }, [meeting]);

  const roomSettings = useMemo(
    () => ({
      isLocked: Boolean(meeting?.settings?.isLocked),
      waitingRoom: Boolean(meeting?.settings?.waitingRoomEnabled),
      allowScreenShare: meeting?.settings?.allowParticipantScreenShare ?? true,
      allowChat: meeting?.settings?.chatEnabled ?? true,
    }),
    [meeting]
  );

  const activeSpeakerSet = useMemo(
    () => new Set(activeSpeakerIds.map(String)),
    [activeSpeakerIds]
  );

  const selfParticipant = useMemo(
    () => ({
      id: String(user?.id || 'self'),
      name: displayName,
      email: user?.email || '',
      isSelf: true,
      isHost: isCurrentUserHost,
      isMuted,
      isCameraOn,
      isScreenSharing,
      isSpeaking:
        !isMuted &&
        (localIsSpeaking || activeSpeakerSet.has(String(user?.id || 'self'))),
      isHandRaised,
      avatarColor: user?.avatarColor || '#1a73e8',
      stream: localStream,
      connectionState: roomConnectionState,
    }),
    [
      user?.id,
      user?.email,
      displayName,
      isCurrentUserHost,
      isMuted,
      isCameraOn,
      isScreenSharing,
      localIsSpeaking,
      activeSpeakerSet,
      isHandRaised,
      user?.avatarColor,
      localStream,
      roomConnectionState,
    ]
  );

  const otherParticipants = useMemo(() => {
    return realParticipants
      .filter((p) => String(p.id) !== String(user?.id))
      .map((p) => {
        const uId = String(p.id);
        const remoteStream = remoteStreams[uId] || null;
        const rawPeerState = peerConnectionStates[uId];
        const connState =
          roomConnectionState === 'failed' || roomConnectionState === 'disconnected'
            ? 'failed'
            : roomConnectionState === 'reconnecting'
            ? 'reconnecting'
            : rawPeerState || 'connecting';
        const isSharing = Boolean(
          p.isScreenSharing ||
            String(activeScreenSharerId) === uId ||
            remoteScreenStreams[uId]
        );
        return {
          id: uId,
          name: p.name || 'Participant',
          email: p.email || '',
          role: p.role || 'user',
          isHost: Boolean(p.isHost),
          isSelf: false,
          isMuted: p.isMuted ?? true,
          isCameraOn: p.isCameraOn ?? false,
          isScreenSharing: isSharing,
          isSpeaking:
            !p.isMuted && connState === 'connected' && activeSpeakerSet.has(uId),
          isHandRaised: Boolean(p.isHandRaised),
          avatarColor: p.avatarColor || getParticipantColor(p.name),
          stream: remoteStream,
          connectionState: connState,
        };
      });
  }, [
    realParticipants,
    user?.id,
    remoteStreams,
    remoteScreenStreams,
    peerConnectionStates,
    roomConnectionState,
    activeScreenSharerId,
    activeSpeakerSet,
  ]);

  const allDisplayParticipants = useMemo(
    () => [selfParticipant, ...otherParticipants],
    [selfParticipant, otherParticipants]
  );

  const orderedDisplayParticipants = useMemo(() => {
    if (!pinnedId) return allDisplayParticipants;
    const pinnedParticipant = allDisplayParticipants.find(
      (p) => String(p.id) === String(pinnedId)
    );
    if (!pinnedParticipant) return allDisplayParticipants;
    return [
      pinnedParticipant,
      ...allDisplayParticipants.filter((p) => String(p.id) !== String(pinnedId)),
    ];
  }, [allDisplayParticipants, pinnedId]);

  const resolvedScreenSharerId = useMemo(() => {
    if (isScreenSharing) return String(user?.id || 'self');
    if (activeScreenSharerId) return String(activeScreenSharerId);
    const firstRemoteScreenId = Object.keys(remoteScreenStreams)[0];
    return firstRemoteScreenId || null;
  }, [isScreenSharing, user?.id, activeScreenSharerId, remoteScreenStreams]);

  const isLocalPresenter = Boolean(
    resolvedScreenSharerId && resolvedScreenSharerId === String(user?.id || 'self')
  );

  const presentationPresenter = useMemo(() => {
    if (!resolvedScreenSharerId) return null;
    return (
      allDisplayParticipants.find(
        (p) => String(p.id) === String(resolvedScreenSharerId)
      ) || null
    );
  }, [allDisplayParticipants, resolvedScreenSharerId]);

  const presentationStream = useMemo(() => {
    if (!resolvedScreenSharerId) return null;
    if (isLocalPresenter) {
      return localScreenStream || livekitService.getScreenStream();
    }
    return (
      remoteScreenStreams[resolvedScreenSharerId] ||
      livekitService.getRemoteScreenStream(resolvedScreenSharerId)
    );
  }, [
    resolvedScreenSharerId,
    isLocalPresenter,
    localScreenStream,
    remoteScreenStreams,
  ]);

  // Waiting room Socket.IO lifecycle (before LiveKit admission)
  useEffect(() => {
    if (!meetingId || loadingRoom || roomError || exitState || participantStatus !== 'waiting') {
      return undefined;
    }

    socketService.connect();
    socketService.enterWaitingRoom(meetingId, (ack) => {
      if (ack && !ack.success && ack.message) {
        clearActiveRoomSession(meetingId);
        setRoomError(ack.message);
      }
    });

    const unsubApproved = socketService.on('waiting-room:approved', (payload) => {
      if (payload?.meetingId && payload.meetingId !== meetingId.toLowerCase()) return;
      if (payload?.meeting) {
        setMeeting(payload.meeting);
        syncMeetingInList(payload.meeting);
      }
      setParticipantStatus('joined');
      showToast('The host admitted you to the meeting.', 'success');
    });

    const unsubRejected = socketService.on('waiting-room:rejected', (payload) => {
      if (payload?.meetingId && payload.meetingId !== meetingId.toLowerCase()) return;
      clearActiveRoomSession(meetingId);
      socketService.leaveWaitingRoom(meetingId);
      setParticipantStatus('rejected');
      setRoomError(
        payload?.message || 'Your request to join this meeting was declined by the host.'
      );
    });

    const unsubRemoved = socketService.on('participant:removed', (payload) => {
      if (payload?.meetingId && payload.meetingId !== meetingId.toLowerCase()) return;
      clearActiveRoomSession(meetingId);
      socketService.leaveWaitingRoom(meetingId);
      setParticipantStatus('removed');
      setRoomError(payload?.message || 'You were removed from this meeting by the host.');
    });

    const unsubSettings = socketService.on('meeting:settings-updated', (payload) => {
      if (payload?.meetingId && payload.meetingId !== meetingId.toLowerCase()) return;
      if (payload?.settings) {
        setMeeting((prev) =>
          prev ? { ...prev, settings: { ...(prev.settings || {}), ...payload.settings } } : prev
        );
      }
    });

    const offEnded = socketService.on('meeting:ended', (payload) => {
      clearActiveRoomSession(meetingId);
      socketService.leaveWaitingRoom(meetingId);
      setEndedSummary(payload?.summary || null);
      setExitState('ended');
      showToast('The host has ended this meeting for everyone.', 'info');
    });

    const offCancelled = socketService.on('meeting:cancelled', () => {
      clearActiveRoomSession(meetingId);
      socketService.leaveWaitingRoom(meetingId);
      setRoomError('This meeting was cancelled by the host.');
      showToast('This meeting was cancelled by the host.', 'error');
    });

    return () => {
      unsubApproved?.();
      unsubRejected?.();
      unsubRemoved?.();
      unsubSettings?.();
      offEnded?.();
      offCancelled?.();
      socketService.leaveWaitingRoom(meetingId);
    };
  }, [
    meetingId,
    loadingRoom,
    roomError,
    exitState,
    participantStatus,
    showToast,
    syncMeetingInList,
  ]);

  useEffect(() => {
    if (!meetingId || loadingRoom || roomError || exitState || participantStatus !== 'joined') {
      return undefined;
    }

    let isSubscribed = true;

    // 1. Configure LiveKit service callbacks
    livekitService.setCallbacks({
      onLocalStream: (stream) => {
        if (isSubscribed) {
          setLocalStream(stream ? new MediaStream(stream.getTracks()) : null);
        }
      },
      onLocalScreenStream: (stream) => {
        if (isSubscribed) {
          setLocalScreenStream(stream ? new MediaStream(stream.getTracks()) : null);
        }
      },
      onLocalTrackMutedChanged: ({ source, isMuted: nextTrackMuted }) => {
        if (!isSubscribed || source !== 'microphone') return;
        setIsMuted(nextTrackMuted);
        if (nextTrackMuted) {
          setLocalIsSpeaking(false);
        }
        initialMediaRef.current.isMuted = nextTrackMuted;
        saveActiveRoomSession(meetingId, {
          initialMicOn: !nextTrackMuted,
          initialCameraOn: isCameraOnRef.current,
          selectedMicId: initialMediaRef.current.audioDeviceId,
          selectedCameraId: initialMediaRef.current.videoDeviceId,
          displayName: customDisplayName,
        });
        socketService.sendMediaState(meetingId, {
          isMuted: nextTrackMuted,
          isCameraOn: isCameraOnRef.current,
        });
      },
      onRemoteStream: (userId, stream) => {
        if (isSubscribed) {
          setRemoteStreams((prev) => ({
            ...prev,
            [userId]: stream ? new MediaStream(stream.getTracks()) : null,
          }));
        }
      },
      onRemoteScreenStream: (userId, stream) => {
        if (!isSubscribed) return;
        setRemoteScreenStreams((prev) => {
          const next = { ...prev };
          if (stream && stream.getVideoTracks().length > 0) {
            next[userId] = new MediaStream(stream.getTracks());
          } else {
            delete next[userId];
          }
          return next;
        });
      },
      onRemoteStreamRemove: (userId) => {
        if (isSubscribed) {
          setRemoteStreams((prev) => {
            const next = { ...prev };
            delete next[userId];
            return next;
          });
          setRemoteScreenStreams((prev) => {
            const next = { ...prev };
            delete next[userId];
            return next;
          });
          setPeerConnectionStates((prev) => {
            const next = { ...prev };
            delete next[userId];
            return next;
          });
          setActiveSpeakerIds((prev) => prev.filter((id) => String(id) !== String(userId)));
        }
      },
      onActiveSpeakersChange: (speakerIds, localSpeaking) => {
        if (!isSubscribed) return;
        setActiveSpeakerIds(Array.isArray(speakerIds) ? speakerIds.map(String) : []);
        if (typeof localSpeaking === 'boolean') {
          setLocalIsSpeaking(localSpeaking);
        }
      },
      onConnectionStateChange: (userId, state) => {
        if (isSubscribed) {
          setPeerConnectionStates((prev) => ({ ...prev, [userId]: state }));
        }
      },
      onRoomConnectionStateChange: (state) => {
        if (isSubscribed && state) {
          setRoomConnectionState(state);
          if (state === 'disconnected' || state === 'failed') {
            setActiveSpeakerIds([]);
            setLocalIsSpeaking(false);
          }
        }
      },
      onScreenShareEnded: () => {
        if (!isSubscribed) return;
        const wasSharing = isScreenSharingRef.current;
        isScreenSharingRef.current = false;
        setIsScreenSharing(false);
        setLocalScreenStream(null);
        setActiveScreenSharerId((current) => (current === String(user?.id) ? null : current));
        if (wasSharing) {
          socketService.stopScreenShare(meetingId);
          showToast('Screen sharing stopped.', 'info');
        }
      },
      onParticipantRemoved: () => {
        if (!isSubscribed) return;
        clearActiveRoomSession(meetingId);
        livekitService.cleanup();
        socketService.leaveMeeting(meetingId);
        setParticipantStatus('removed');
        setRoomError('You were removed from this meeting by the host.');
      },
      onError: (err) => {
        showToast(err.message || 'Media server communication error.', 'error');
      },
    });

    // 2. Obtain LiveKit token & connect to LiveKit SFU room
    async function initLiveKitRoom() {
      try {
        const tokenRes = await apiClient.post('/livekit/token', { meetingId });
        if (!isSubscribed) return;
        const { token, url } = tokenRes.data;
        await livekitService.connect(url, token, {
          audioDeviceId: initialMediaRef.current.audioDeviceId,
          videoDeviceId: initialMediaRef.current.videoDeviceId,
        });
        if (!isSubscribed) return;
        await livekitService.startLocalMedia({
          audio: !initialMediaRef.current.isMuted,
          video: initialMediaRef.current.isCameraOn,
          audioDeviceId: initialMediaRef.current.audioDeviceId,
          videoDeviceId: initialMediaRef.current.videoDeviceId,
        });
      } catch (lkErr) {
        console.warn('[LiveKit SFU] Connection error:', lkErr);
        if (isSubscribed) {
          showToast(lkErr.message || 'Unable to connect to media server.', 'error');
        }
      }
    }

    initLiveKitRoom();

    // 3. Connect socket for presence, chat, and host controls
    socketService.connect();
    socketService.joinMeeting(
      meetingId,
      {
        isMuted: initialMediaRef.current.isMuted,
        isCameraOn: initialMediaRef.current.isCameraOn,
        isHandRaised: initialMediaRef.current.isHandRaised,
      },
      (ack) => {
        if (ack?.success && Array.isArray(ack?.participants)) {
          setRealParticipants(ack.participants);
          const sharer = ack.participants.find((p) => p.isScreenSharing);
          if (sharer) {
            setActiveScreenSharerId(String(sharer.id));
            if (String(sharer.id) === String(user?.id)) {
              setIsScreenSharing(true);
            }
          }
          const selfPart = ack.participants.find((p) => String(p.id) === String(user?.id));
          if (selfPart && typeof selfPart.isHandRaised === 'boolean') {
            setIsHandRaised(selfPart.isHandRaised);
          }
        }
      }
    );

    // 4. Socket.IO presence and chat event listeners
    const unsubParticipants = socketService.on('meeting:participants', (payload) => {
      if (Array.isArray(payload?.participants)) {
        setRealParticipants(payload.participants);
        const sharer = payload.participants.find((p) => p.isScreenSharing);
        if (sharer) {
          setActiveScreenSharerId(String(sharer.id));
          if (String(sharer.id) === String(user?.id)) {
            setIsScreenSharing(true);
          }
        }
        const selfPart = payload.participants.find((p) => String(p.id) === String(user?.id));
        if (selfPart && typeof selfPart.isHandRaised === 'boolean') {
          setIsHandRaised(selfPart.isHandRaised);
        }
        const activeIds = new Set(payload.participants.map((p) => String(p.id)));
        const selfId = String(user?.id || 'self');
        setPinnedId((prev) =>
          prev && String(prev) !== selfId && !activeIds.has(String(prev)) ? null : prev
        );
      }
    });

    const unsubJoined = socketService.on('participant:joined', (payload) => {
      if (payload?.participant) {
        setRealParticipants((prev) => {
          const id = String(payload.participant.id);
          const filtered = prev.filter((p) => String(p.id) !== id);
          return [...filtered, payload.participant];
        });
        showToast(`${payload.participant.name} joined the meeting.`, 'info');
      }
    });

    const unsubLeft = socketService.on('participant:left', (payload) => {
      if (payload?.userId) {
        const leftId = String(payload.userId);
        setRealParticipants((prev) => prev.filter((p) => String(p.id) !== leftId));
        setRemoteStreams((prev) => {
          const next = { ...prev };
          delete next[leftId];
          return next;
        });
        setRemoteScreenStreams((prev) => {
          const next = { ...prev };
          delete next[leftId];
          return next;
        });
        setPeerConnectionStates((prev) => {
          const next = { ...prev };
          delete next[leftId];
          return next;
        });
        setActiveSpeakerIds((prev) => prev.filter((id) => String(id) !== leftId));
        setActiveScreenSharerId((prev) => (prev && String(prev) === leftId ? null : prev));
        setPinnedId((prev) => (prev && String(prev) === leftId ? null : prev));
        const name = payload.user?.name || 'A participant';
        showToast(`${name} left the meeting.`, 'info');
      }
    });

    const unsubMediaState = socketService.on('participant:media-state', (payload) => {
      if (!payload?.userId) return;
      setRealParticipants((prev) =>
        prev.map((p) =>
          String(p.id) === String(payload.userId)
            ? {
                ...p,
                isMuted: typeof payload.isMuted === 'boolean' ? payload.isMuted : p.isMuted,
                isCameraOn: typeof payload.isCameraOn === 'boolean' ? payload.isCameraOn : p.isCameraOn,
              }
            : p
        )
      );
    });

    const unsubHandState = socketService.on('participant:hand-state', (payload) => {
      if (!payload?.meetingId) return;
      const uId = String(payload.userId);
      const raised = Boolean(payload.isHandRaised);

      if (uId === String(user?.id)) {
        setIsHandRaised(raised);
      } else {
        const participantName = payload.userName || 'A participant';
        if (raised) {
          showToast(`${participantName} raised their hand.`, 'info');
        }
      }

      setRealParticipants((prev) =>
        prev.map((p) =>
          String(p.id) === uId ? { ...p, isHandRaised: raised } : p
        )
      );
    });

    const unsubScreenState = socketService.on('participant:screenshare-state', (payload) => {
      if (!payload?.meetingId) return;
      const uId = String(payload.userId);
      const isSharing = Boolean(payload.isSharing);

      if (isSharing) {
        setActiveScreenSharerId(uId);
        if (uId === String(user?.id)) {
          setIsScreenSharing(true);
        } else {
          const sharerName = payload.userName || 'A participant';
          showToast(`${sharerName} started sharing their screen.`, 'info');
        }
      } else {
        setActiveScreenSharerId((current) => (current === uId ? null : current));
        if (uId === String(user?.id)) {
          setIsScreenSharing(false);
        } else {
          const sharerName = payload.userName || 'A participant';
          showToast(`${sharerName} stopped sharing their screen.`, 'info');
        }
      }

      setRealParticipants((prev) =>
        prev.map((p) =>
          String(p.id) === uId ? { ...p, isScreenSharing: isSharing } : p
        )
      );
    });

    const unsubScreenError = socketService.on('screenshare:error', (payload) => {
      showToast(payload?.message || 'Screen sharing error.', 'error');
    });

    const unsubMessage = socketService.on('chat:message', (payload) => {
      if (!payload?.id) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === payload.id)) return prev;
        return [
          ...prev,
          {
            id: payload.id,
            senderId: payload.senderId,
            senderName: payload.senderName,
            text: payload.text,
            timestamp: formatChatTime(payload.timestamp),
            isSelf: String(payload.senderId) === String(user?.id),
          },
        ];
      });

      const isOwn = String(payload.senderId) === String(user?.id);
      if (!isOwn && activeSidebarRef.current !== 'chat') {
        setUnreadCount((cnt) => cnt + 1);
      }
    });

    const unsubChatError = socketService.on('chat:error', (payload) => {
      showToast(payload?.message || 'Chat error occurred.', 'error');
    });

    const unsubMeetingError = socketService.on('meeting:error', (payload) => {
      showToast(payload?.message || 'Meeting real-time error.', 'error');
    });

    const offEnded = socketService.on('meeting:ended', (payload) => {
      clearActiveRoomSession(meetingId);
      livekitService.cleanup();
      setEndedSummary(payload?.summary || null);
      setExitState('ended');
      showToast('The host has ended this meeting for everyone.', 'info');
    });

    const offCancelled = socketService.on('meeting:cancelled', () => {
      clearActiveRoomSession(meetingId);
      livekitService.cleanup();
      setRoomError('This meeting was cancelled by the host.');
      showToast('This meeting was cancelled by the host.', 'error');
    });

    const unsubSettings = socketService.on('meeting:settings-updated', (payload) => {
      if (payload?.meetingId && payload.meetingId !== meetingId.toLowerCase()) return;
      if (payload?.settings) {
        setMeeting((prev) =>
          prev ? { ...prev, settings: { ...(prev.settings || {}), ...payload.settings } } : prev
        );
        if (typeof payload.settings.isLocked === 'boolean' && String(hostId) !== String(user?.id)) {
          showToast(
            payload.settings.isLocked
              ? 'The host locked this meeting room.'
              : 'The host unlocked this meeting room.',
            'info'
          );
        }
      }
    });

    const unsubWaiting = socketService.on('waiting-room:updated', (payload) => {
      if (payload?.meetingId && payload.meetingId !== meetingId.toLowerCase()) return;
      if (Array.isArray(payload?.waitingParticipants)) {
        const nextList = payload.waitingParticipants;
        setWaitingParticipants((prev) => {
          const prevIds = new Set(prev.map((w) => w.id));
          const added = nextList.filter((w) => !prevIds.has(w.id));
          if (added.length > 0) {
            showToast(
              `${added[0].name} is waiting in the waiting room.`,
              'info'
            );
          }
          return nextList;
        });
      }
    });

    const unsubHostMuted = socketService.on('host:muted', (payload) => {
      if (payload?.meetingId && payload.meetingId !== meetingId.toLowerCase()) return;
      setIsMuted(true);
      initialMediaRef.current.isMuted = true;
      saveActiveRoomSession(meetingId, {
        initialMicOn: false,
        initialCameraOn: isCameraOnRef.current,
        selectedMicId: initialMediaRef.current.audioDeviceId,
        selectedCameraId: initialMediaRef.current.videoDeviceId,
        displayName: customDisplayName,
      });
      livekitService.setMicrophoneEnabled(false).catch(() => {});
      showToast(payload?.message || 'The host muted your microphone.', 'info');
    });

    const unsubRemoved = socketService.on('participant:removed', (payload) => {
      if (payload?.meetingId && payload.meetingId !== meetingId.toLowerCase()) return;
      clearActiveRoomSession(meetingId);
      livekitService.cleanup();
      socketService.leaveMeeting(meetingId);
      setParticipantStatus('removed');
      setRoomError(payload?.message || 'You were removed from this meeting by the host.');
    });

    return () => {
      isSubscribed = false;
      unsubParticipants?.();
      unsubJoined?.();
      unsubLeft?.();
      unsubMediaState?.();
      unsubHandState?.();
      unsubScreenState?.();
      unsubScreenError?.();
      unsubMessage?.();
      unsubChatError?.();
      unsubMeetingError?.();
      unsubSettings?.();
      unsubWaiting?.();
      unsubHostMuted?.();
      unsubRemoved?.();
      offEnded?.();
      offCancelled?.();
      livekitService.cleanup();
      socketService.leaveMeeting(meetingId);
      setActiveSpeakerIds([]);
      setLocalIsSpeaking(false);
      setLocalScreenStream(null);
      setRemoteScreenStreams({});
    };
  }, [
    meetingId,
    loadingRoom,
    roomError,
    exitState,
    participantStatus,
    user?.id,
    hostId,
    customDisplayName,
    showToast,
  ]);

  const handleToggleSidebar = (panel) => {
    setActiveSidebar((prev) => {
      const next = prev === panel ? null : panel;
      if (next === 'chat') setUnreadCount(0);
      return next;
    });
  };

  const handleSendMessage = (text) => {
    if (!roomSettings.allowChat) {
      showToast('In-meeting chat is currently disabled by the host.', 'error');
      return;
    }
    if (!text || !text.trim()) return;

    try {
      socketService.sendMessage(meetingId, text.trim(), (ack) => {
        if (!ack?.success) {
          showToast(ack?.message || 'Failed to send message.', 'error');
        }
      });
    } catch (err) {
      showToast(err.message || 'Unable to send message via socket.', 'error');
    }
  };

  const handleToggleScreenShare = async () => {
    const isCurrentlyLocalSharing =
      isScreenSharing ||
      (activeScreenSharerId && String(activeScreenSharerId) === String(user?.id));

    if (!isCurrentlyLocalSharing && !roomSettings.allowScreenShare && !isCurrentUserHost) {
      showToast('Screen sharing is disabled by the host.', 'error');
      return;
    }

    if (isCurrentlyLocalSharing) {
      screenShareAttemptRef.current += 1;
      isScreenSharingRef.current = false;
      setIsScreenSharing(false);
      setLocalScreenStream(null);
      setActiveScreenSharerId((current) => (current === String(user?.id) ? null : current));
      setRealParticipants((prev) =>
        prev.map((p) => (String(p.id) === String(user?.id) ? { ...p, isScreenSharing: false } : p))
      );

      socketService.stopScreenShare(meetingId, (ack) => {
        if (!ack?.success && ack?.message) {
          console.warn('[ScreenShare Stop]', ack.message);
        }
      });

      try {
        await livekitService.stopScreenShare();
      } catch (err) {
        console.warn('[LiveKit] stopScreenShare warning:', err);
      }
      showToast('Screen sharing stopped.', 'info');
    } else {
      if (activeScreenSharerId && String(activeScreenSharerId) !== String(user?.id)) {
        showToast('Another participant is already sharing their screen.', 'error');
        return;
      }

      const attemptId = ++screenShareAttemptRef.current;

      socketService.startScreenShare(meetingId, async (ack) => {
        if (!ack?.success) {
          showToast(ack?.message || 'Unable to start screen sharing at this time.', 'error');
          return;
        }

        if (screenShareAttemptRef.current !== attemptId) {
          socketService.stopScreenShare(meetingId);
          return;
        }

        try {
          await livekitService.startScreenShare();
          if (screenShareAttemptRef.current !== attemptId) {
            await livekitService.stopScreenShare();
            socketService.stopScreenShare(meetingId);
            return;
          }
          isScreenSharingRef.current = true;
          setIsScreenSharing(true);
          setActiveScreenSharerId(String(user?.id));
          showToast('Screen sharing started.', 'success');
        } catch (captureErr) {
          isScreenSharingRef.current = false;
          setIsScreenSharing(false);
          setLocalScreenStream(null);
          setActiveScreenSharerId((current) => (current === String(user?.id) ? null : current));
          socketService.stopScreenShare(meetingId);
          showToast(captureErr.message || 'Screen capture was cancelled or failed.', 'error');
        }
      });
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (nextMuted) {
      setLocalIsSpeaking(false);
    }
    initialMediaRef.current.isMuted = nextMuted;
    saveActiveRoomSession(meetingId, {
      initialMicOn: !nextMuted,
      initialCameraOn: isCameraOn,
      selectedMicId: initialMediaRef.current.audioDeviceId,
      selectedCameraId: initialMediaRef.current.videoDeviceId,
      displayName: customDisplayName,
    });
    livekitService.setMicrophoneEnabled(!nextMuted).catch((err) => {
      console.warn('[LiveKit Mute error]', err.message);
    });
    socketService.sendMediaState(meetingId, { isMuted: nextMuted, isCameraOn });
    showToast(nextMuted ? 'Microphone muted.' : 'Microphone unmuted.', 'info');
  };

  const handleToggleCamera = () => {
    const nextCamera = !isCameraOn;
    setIsCameraOn(nextCamera);
    initialMediaRef.current.isCameraOn = nextCamera;
    saveActiveRoomSession(meetingId, {
      initialMicOn: !isMuted,
      initialCameraOn: nextCamera,
      selectedMicId: initialMediaRef.current.audioDeviceId,
      selectedCameraId: initialMediaRef.current.videoDeviceId,
      displayName: customDisplayName,
    });
    livekitService.setCameraEnabled(nextCamera).catch((err) => {
      console.warn('[LiveKit Camera error]', err.message);
    });
    socketService.sendMediaState(meetingId, { isMuted, isCameraOn: nextCamera });
    showToast(nextCamera ? 'Camera turned on.' : 'Camera turned off.', 'info');
  };

  const handleToggleHand = () => {
    const nextHand = !isHandRaised;
    setIsHandRaised(nextHand);
    if (meetingId && socketService.isConnected()) {
      socketService.sendHandState(meetingId, nextHand);
    }
  };

  const handleMuteParticipant = async (targetUserId) => {
    if (!isCurrentUserHost || !targetUserId) return;
    setMutingUserId(targetUserId);
    try {
      const result = await meetingService.muteParticipant(meetingId, targetUserId);
      setRealParticipants((prev) =>
        prev.map((p) => (String(p.id) === String(targetUserId) ? { ...p, isMuted: true } : p))
      );
      showToast(
        result?.hadAudioTrack
          ? 'Participant microphone muted.'
          : 'Participant microphone is muted.',
        'info'
      );
    } catch (err) {
      showToast(err.message || 'Unable to mute participant.', 'error');
    } finally {
      setMutingUserId(null);
    }
  };

  const handleMuteAll = async () => {
    if (!isCurrentUserHost) return;
    setMutingAll(true);
    try {
      const result = await meetingService.muteAllParticipants(meetingId);
      const mutedSet = new Set((result?.mutedUserIds || []).map(String));
      if (mutedSet.size > 0) {
        setRealParticipants((prev) =>
          prev.map((p) => (mutedSet.has(String(p.id)) ? { ...p, isMuted: true } : p))
        );
      }
      if (result?.failedUserIds?.length > 0) {
        showToast(
          `Muted ${mutedSet.size} participant(s); failed for ${result.failedUserIds.length}.`,
          'error'
        );
      } else {
        showToast('All other participants have been muted.', 'success');
      }
    } catch (err) {
      showToast(err.message || 'Unable to mute all participants.', 'error');
    } finally {
      setMutingAll(false);
    }
  };

  const handleApproveWaiting = async (targetUserId) => {
    if (!isCurrentUserHost || !targetUserId) return;
    setWaitingActionUserId(targetUserId);
    try {
      const result = await meetingService.approveWaitingParticipant(meetingId, targetUserId);
      setWaitingParticipants(result?.waitingParticipants || []);
      if (result?.meeting) {
        setMeeting(result.meeting);
        syncMeetingInList(result.meeting);
      }
      showToast('Participant admitted to the meeting.', 'success');
    } catch (err) {
      showToast(err.message || 'Unable to admit participant.', 'error');
    } finally {
      setWaitingActionUserId(null);
    }
  };

  const handleRejectWaiting = async (targetUserId) => {
    if (!isCurrentUserHost || !targetUserId) return;
    setWaitingActionUserId(targetUserId);
    try {
      const result = await meetingService.rejectWaitingParticipant(meetingId, targetUserId);
      setWaitingParticipants(result?.waitingParticipants || []);
      if (result?.meeting) {
        setMeeting(result.meeting);
        syncMeetingInList(result.meeting);
      }
      showToast('Participant declined from waiting room.', 'info');
    } catch (err) {
      showToast(err.message || 'Unable to decline participant.', 'error');
    } finally {
      setWaitingActionUserId(null);
    }
  };

  const handleRequestRemoveParticipant = (participant) => {
    if (!isCurrentUserHost || !participant?.id) return;
    setConfirmRemoveTarget(participant);
  };

  const handleConfirmRemoveParticipant = async () => {
    if (!isCurrentUserHost || !confirmRemoveTarget?.id) return;
    const targetId = String(confirmRemoveTarget.id);
    const targetName = confirmRemoveTarget.name || 'Participant';
    setRemovingUserId(targetId);
    try {
      const result = await meetingService.removeParticipant(meetingId, targetId);
      setRealParticipants((prev) => prev.filter((p) => String(p.id) !== targetId));
      if (Array.isArray(result?.waitingParticipants)) {
        setWaitingParticipants(result.waitingParticipants);
      }
      if (result?.meeting) {
        setMeeting(result.meeting);
        syncMeetingInList(result.meeting);
      }
      if (pinnedId === targetId) setPinnedId(null);
      setConfirmRemoveTarget(null);
      showToast(`${targetName} was removed from the meeting.`, 'info');
    } catch (err) {
      showToast(err.message || 'Unable to remove participant.', 'error');
    } finally {
      setRemovingUserId(null);
    }
  };

  const handleUpdateRoomSetting = async (key, value) => {
    const fieldMap = {
      isLocked: 'isLocked',
      waitingRoom: 'waitingRoomEnabled',
      allowScreenShare: 'allowParticipantScreenShare',
      allowChat: 'chatEnabled',
    };
    const backendKey = fieldMap[key];
    if (!backendKey || !isCurrentUserHost) return;

    setUpdatingSettingKey(key);
    try {
      const updated = await meetingService.updateMeeting(meetingId, {
        settings: { [backendKey]: value },
      });
      setMeeting(updated);
      syncMeetingInList(updated);
      if (key === 'isLocked') {
        showToast(
          value
            ? 'Meeting room locked. New guests cannot join.'
            : 'Meeting room unlocked.',
          'info'
        );
      } else if (key === 'waitingRoom') {
        showToast(
          value ? 'Waiting room enabled.' : 'Waiting room disabled.',
          'info'
        );
      } else {
        showToast('Meeting room setting saved.', 'success');
      }
    } catch (err) {
      showToast(err.message || 'Failed to update meeting setting.', 'error');
    } finally {
      setUpdatingSettingKey(null);
    }
  };

  const handleCopyInvite = async () => {
    const link = meeting?.meetingLink || buildMeetingLink(meetingId);
    const ok = await copyTextToClipboard(link);
    if (ok) showToast('Meeting invite link copied.', 'success');
  };

  const handleLeave = async () => {
    setSubmittingLeaveOrEnd(true);
    try {
      clearActiveRoomSession(meetingId);
      livekitService.cleanup();
      socketService.leaveWaitingRoom(meetingId);
      socketService.leaveMeeting(meetingId);
      await meetingService.leaveMeeting(meetingId);
      await fetchDashboardMeetings();
      showToast('You left the meeting.', 'info');
      navigate('/dashboard', { replace: true });
    } catch (err) {
      showToast(err.message || 'Unable to update meeting leave status.', 'error');
    } finally {
      setSubmittingLeaveOrEnd(false);
    }
  };

  const handleEndForAll = async () => {
    setSubmittingLeaveOrEnd(true);
    try {
      clearActiveRoomSession(meetingId);
      livekitService.cleanup();
      const result = await meetingService.endMeeting(meetingId);
      if (result?.meeting) {
        setMeeting(result.meeting);
        syncMeetingInList(result.meeting);
      }
      setEndedSummary(result?.summary || null);
      await fetchDashboardMeetings();
      setShowEndConfirm(false);
      setShowHostModal(false);
      setExitState('ended');
      showToast('Meeting ended for all participants.', 'info');
    } catch (err) {
      showToast(err.message || 'Unable to end meeting.', 'error');
    } finally {
      setSubmittingLeaveOrEnd(false);
    }
  };

  const handleRejoin = async () => {
    setExitState(null);
    setEndedSummary(null);
    await loadAndJoinMeeting();
  };

  if (loadingRoom) {
    return (
      <div
        className="ms-room-shell"
        style={{ alignItems: 'center', justifyContent: 'center', padding: 24 }}
      >
        <p style={{ fontSize: 16, color: '#e8eaed' }}>
          Connecting to MeetSpace room <strong>{meetingId}</strong>...
        </p>
      </div>
    );
  }

  if (roomError) {
    return (
      <div
        className="ms-room-shell"
        style={{ alignItems: 'center', justifyContent: 'center', padding: 24 }}
      >
        <div
          style={{
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            borderRadius: 'var(--radius-xl)',
            padding: '34px 30px',
            maxWidth: 460,
            width: '100%',
            textAlign: 'center',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          <AlertCircle size={36} color="var(--color-danger)" style={{ marginBottom: 12 }} />
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>Unable to Join Room</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14.5, marginBottom: 22 }}>
            {roomError}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            {meetingId && participantStatus !== 'removed' && participantStatus !== 'rejected' && (
              <Button variant="outline" onClick={loadAndJoinMeeting}>
                Retry
              </Button>
            )}
            <Button variant="primary" onClick={() => navigate('/dashboard')}>
              <ArrowLeft size={16} />
              <span>Back to Dashboard</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (participantStatus === 'waiting') {
    return (
      <div
        className="ms-room-shell"
        style={{ alignItems: 'center', justifyContent: 'center', padding: 24 }}
      >
        <div
          style={{
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            borderRadius: 'var(--radius-xl)',
            padding: '36px 32px',
            maxWidth: 460,
            width: '100%',
            textAlign: 'center',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          <Badge variant="warning" style={{ marginBottom: 14 }}>
            <Clock size={12} /> Waiting Room
          </Badge>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>
            Waiting for the host to let you in
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14.5, marginBottom: 18 }}>
            <strong>{meetingTitle}</strong> ({meetingId}) · Host: {hostName}
          </p>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13.5,
              color: 'var(--text-secondary)',
              marginBottom: 24,
            }}
          >
            <Loader2 size={16} className="ms-spin" color="var(--color-primary)" />
            <span>You will enter automatically once approved.</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <Button
              variant="outline"
              onClick={handleLeave}
              loading={submittingLeaveOrEnd}
            >
              <ArrowLeft size={16} />
              <span>Leave Waiting Room</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (exitState) {
    return (
      <div
        className="ms-room-shell"
        style={{ alignItems: 'center', justifyContent: 'center', padding: 24 }}
      >
        <div
          style={{
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            borderRadius: 'var(--radius-xl)',
            padding: '36px 32px',
            maxWidth: 460,
            width: '100%',
            textAlign: 'center',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          <Badge variant={exitState === 'ended' ? 'danger' : 'neutral'} style={{ marginBottom: 12 }}>
            {exitState === 'ended' ? 'Session Ended by Host' : 'Left Meeting'}
          </Badge>
          <h1 style={{ fontSize: 24, marginBottom: 8 }}>
            {exitState === 'ended'
              ? 'The meeting has ended'
              : 'You left the meeting'}
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginBottom: 24 }}>
            {meetingTitle} ({meetingId}) · Session timer {formatElapsedTimer(elapsedSeconds)}
            {endedSummary && ` · ${endedSummary.totalParticipants} total participant(s)`}
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            {exitState === 'left' && meeting?.status !== 'ended' && (
              <Button variant="outline" onClick={handleRejoin}>
                <RotateCcw size={16} />
                <span>Rejoin Room</span>
              </Button>
            )}
            <Button variant="primary" onClick={() => navigate('/dashboard')}>
              <ArrowLeft size={16} />
              <span>Return to Dashboard</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ms-room-shell">
      <header className="ms-room-header">
        <div className="ms-room-header__left">
          <h1 className="ms-room-title">{meetingTitle}</h1>
          <button
            type="button"
            className="ms-room-code-btn"
            onClick={handleCopyInvite}
            title="Copy meeting link"
          >
            <span>{meetingId}</span>
            <Copy size={12} />
          </button>
          <span
            className="ms-room-timer"
            title="Active real-time participants in this room"
          >
            <Users size={13} />
            {allDisplayParticipants.length} joined
          </span>
          {roomSettings.isLocked && (
            <Badge variant="warning">
              <Lock size={11} /> Locked
            </Badge>
          )}
        </div>

        <div className="ms-room-header__right">
          <Badge variant={isCurrentUserHost ? 'primary' : 'neutral'}>
            <ShieldCheck size={12} /> {isCurrentUserHost ? 'Host' : 'Participant'}
          </Badge>
          <span className="ms-room-timer" title="Elapsed meeting duration">
            <span className="ms-live-dot" />
            {formatElapsedTimer(elapsedSeconds)}
          </span>
        </div>
      </header>

      <div className="ms-room-workspace">
        <section className="ms-room-stage" aria-label="Video stage">
          {resolvedScreenSharerId ? (
            <div
              className={`ms-presentation-layout ${
                activeSidebar ? 'ms-presentation-layout--with-sidebar' : ''
              }`}
            >
              <ScreenShareStage
                stream={presentationStream}
                presenter={presentationPresenter}
                isLocalPresenter={isLocalPresenter}
                onStopSharing={handleToggleScreenShare}
              />

              <div
                className="ms-participant-strip"
                aria-label="Meeting participants"
              >
                {orderedDisplayParticipants.map((participant) => (
                  <VideoTile
                    key={participant.id}
                    participant={participant}
                    isSelf={Boolean(participant.isSelf)}
                    isPinned={pinnedId === participant.id}
                    compact
                    onTogglePin={(id) =>
                      setPinnedId((prev) => (prev === id ? null : id))
                    }
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className={`ms-video-grid ${getVideoGridLayoutClass(orderedDisplayParticipants.length)}`}>
              {orderedDisplayParticipants.map((participant) => (
                <VideoTile
                  key={participant.id}
                  participant={participant}
                  isSelf={Boolean(participant.isSelf)}
                  isPinned={pinnedId === participant.id}
                  onTogglePin={(id) =>
                    setPinnedId((prev) => (prev === id ? null : id))
                  }
                />
              ))}
            </div>
          )}
        </section>

        {activeSidebar && (
          <aside className="ms-room-sidebar" aria-label="Meeting side panel">
            <div className="ms-sidebar-header">
              <div className="ms-sidebar-tabs">
                <button
                  type="button"
                  className={`ms-sidebar-tab ${
                    activeSidebar === 'chat' ? 'ms-sidebar-tab--active' : ''
                  }`}
                  onClick={() => {
                    setActiveSidebar('chat');
                    setUnreadCount(0);
                  }}
                >
                  In-call Chat
                </button>
                <button
                  type="button"
                  className={`ms-sidebar-tab ${
                    activeSidebar === 'participants' ? 'ms-sidebar-tab--active' : ''
                  }`}
                  onClick={() => setActiveSidebar('participants')}
                >
                  People ({allDisplayParticipants.length})
                </button>
              </div>
              <button
                type="button"
                className="ms-modal__close"
                onClick={() => setActiveSidebar(null)}
                aria-label="Close side panel"
              >
                <X size={18} />
              </button>
            </div>

            {activeSidebar === 'chat' ? (
              <MeetingChat
                messages={messages}
                onSendMessage={handleSendMessage}
              />
            ) : (
              <ParticipantsPanel
                participants={allDisplayParticipants}
                waitingParticipants={waitingParticipants}
                isCurrentUserHost={isCurrentUserHost}
                pinnedId={pinnedId}
                mutingAll={mutingAll}
                mutingUserId={mutingUserId}
                removingUserId={removingUserId}
                waitingActionUserId={waitingActionUserId}
                onTogglePin={(id) =>
                  setPinnedId((prev) => (prev === id ? null : id))
                }
                onMuteParticipant={handleMuteParticipant}
                onMuteAll={handleMuteAll}
                onRemoveParticipant={handleRequestRemoveParticipant}
                onApproveWaiting={handleApproveWaiting}
                onRejectWaiting={handleRejectWaiting}
              />
            )}
          </aside>
        )}
      </div>

      <MeetingControlsBar
        isMuted={isMuted}
        isCameraOn={isCameraOn}
        isScreenSharing={isScreenSharing}
        isHandRaised={isHandRaised}
        activeSidebar={activeSidebar}
        participantCount={allDisplayParticipants.length}
        waitingCount={isCurrentUserHost ? waitingParticipants.length : 0}
        unreadCount={unreadCount}
        isHost={isCurrentUserHost}
        onToggleMute={handleToggleMute}
        onToggleCamera={handleToggleCamera}
        onToggleScreenShare={handleToggleScreenShare}
        onToggleHand={handleToggleHand}
        onToggleSidebar={handleToggleSidebar}
        onOpenInfo={() => setShowInfoModal(true)}
        onOpenHostControls={() => setShowHostModal(true)}
        onLeaveMeeting={handleLeave}
        onRequestEndMeeting={() => setShowEndConfirm(true)}
      />

      <MeetingInfoModal
        isOpen={showInfoModal}
        onClose={() => setShowInfoModal(false)}
        meetingId={meetingId}
        title={meetingTitle}
        hostName={hostName}
      />

      <HostControlsModal
        isOpen={showHostModal}
        onClose={() => setShowHostModal(false)}
        roomSettings={roomSettings}
        updatingSettingKey={updatingSettingKey}
        mutingAll={mutingAll}
        waitingParticipants={waitingParticipants}
        waitingActionUserId={waitingActionUserId}
        onUpdateRoomSetting={handleUpdateRoomSetting}
        onMuteAll={handleMuteAll}
        onApproveWaiting={handleApproveWaiting}
        onRejectWaiting={handleRejectWaiting}
        onEndMeetingForAll={() => {
          setShowHostModal(false);
          setShowEndConfirm(true);
        }}
      />

      <Modal
        isOpen={Boolean(confirmRemoveTarget)}
        onClose={() => setConfirmRemoveTarget(null)}
        title={`Remove ${confirmRemoveTarget?.name || 'participant'}?`}
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setConfirmRemoveTarget(null)}
              disabled={Boolean(removingUserId)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleConfirmRemoveParticipant}
              loading={Boolean(removingUserId)}
            >
              Remove Participant
            </Button>
          </>
        }
      >
        <p style={{ color: 'var(--text-secondary)', fontSize: 14.5 }}>
          {confirmRemoveTarget?.name || 'This participant'} will be disconnected from the meeting
          room immediately and will not be able to rejoin this session.
        </p>
      </Modal>

      <Modal
        isOpen={showEndConfirm}
        onClose={() => setShowEndConfirm(false)}
        title="End meeting for everyone?"
        footer={
          <>
            <Button variant="outline" onClick={() => setShowEndConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleEndForAll}
              loading={submittingLeaveOrEnd}
            >
              End Meeting for All
            </Button>
          </>
        }
      >
        <p style={{ color: 'var(--text-secondary)', fontSize: 14.5 }}>
          Ending the meeting will mark this session as ended in the backend for all{' '}
          {backendActiveCount} active participant(s).
        </p>
      </Modal>
    </div>
  );
}
