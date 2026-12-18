import { DisconnectReason, Room, RoomEvent, Track, VideoPresets } from 'livekit-client';

export class LiveKitService {
  constructor() {
    this.room = null;
    this.localStream = null;
    this.screenStream = null;
    this.remoteStreams = new Map(); // Map<userId, MediaStream> (camera + mic only)
    this.remoteScreenStreams = new Map(); // Map<userId, MediaStream> (screen share only)
    this.audioElements = new Map(); // Map<trackSid, HTMLAudioElement>
    this.connectionStates = new Map(); // Map<userId, string>
    this.activeSpeakerIds = new Set(); // Set<userId>
    this.callbacks = {
      onLocalStream: () => {},
      onLocalScreenStream: () => {},
      onLocalTrackMutedChanged: () => {},
      onRemoteStream: () => {},
      onRemoteScreenStream: () => {},
      onRemoteStreamRemove: () => {},
      onActiveSpeakersChange: () => {},
      onConnectionStateChange: () => {},
      onRoomConnectionStateChange: () => {},
      onScreenShareEnded: () => {},
      onParticipantConnected: () => {},
      onParticipantDisconnected: () => {},
      onParticipantRemoved: () => {},
      onError: () => {},
    };
  }

  setCallbacks(callbacks = {}) {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  getLocalStream() {
    return this.localStream;
  }

  getScreenStream() {
    return this.screenStream;
  }

  getRemoteStream(userId) {
    return this.remoteStreams.get(String(userId)) || null;
  }

  getRemoteScreenStream(userId) {
    return this.remoteScreenStreams.get(String(userId)) || null;
  }

  getConnectionState(userId) {
    return this.connectionStates.get(String(userId)) || 'connected';
  }

  getActiveSpeakerIds() {
    return Array.from(this.activeSpeakerIds);
  }

  isScreenSharing() {
    return Boolean(this.screenStream && this.screenStream.active);
  }

  resolveParticipantId(participant) {
    if (!participant) return '';
    if (participant.identity) {
      return String(participant.identity);
    }
    if (participant.metadata) {
      try {
        const parsed = JSON.parse(participant.metadata);
        if (parsed?.userId) return String(parsed.userId);
      } catch {
        // Ignore malformed participant metadata
      }
    }
    return '';
  }

  getOrCreateRemoteStream(userId) {
    const id = String(userId);
    let stream = this.remoteStreams.get(id);
    if (!stream) {
      stream = new MediaStream();
      this.remoteStreams.set(id, stream);
    }
    return stream;
  }

  getOrCreateRemoteScreenStream(userId) {
    const id = String(userId);
    let stream = this.remoteScreenStreams.get(id);
    if (!stream) {
      stream = new MediaStream();
      this.remoteScreenStreams.set(id, stream);
    }
    return stream;
  }

  handleRemoteTrackAdded(track, publication, participant) {
    const uId = this.resolveParticipantId(participant);
    if (!uId || !track) return;

    const source = publication?.source ?? track.source;

    if (track.kind === Track.Kind.Video) {
      if (source === Track.Source.ScreenShare) {
        const screenStream = this.getOrCreateRemoteScreenStream(uId);
        const existingVideoTracks = screenStream.getVideoTracks();
        if (track.mediaStreamTrack && !existingVideoTracks.includes(track.mediaStreamTrack)) {
          existingVideoTracks.forEach((t) => screenStream.removeTrack(t));
          screenStream.addTrack(track.mediaStreamTrack);
        }
        this.callbacks.onRemoteScreenStream(uId, screenStream);
      } else {
        const cameraStream = this.getOrCreateRemoteStream(uId);
        const existingVideoTracks = cameraStream.getVideoTracks();
        if (track.mediaStreamTrack && !existingVideoTracks.includes(track.mediaStreamTrack)) {
          existingVideoTracks.forEach((t) => cameraStream.removeTrack(t));
          cameraStream.addTrack(track.mediaStreamTrack);
        }
        this.callbacks.onRemoteStream(uId, cameraStream);
      }
    } else if (track.kind === Track.Kind.Audio) {
      if (source === Track.Source.ScreenShareAudio) {
        const screenStream = this.getOrCreateRemoteScreenStream(uId);
        const existingAudioTracks = screenStream.getAudioTracks();
        if (track.mediaStreamTrack && !existingAudioTracks.includes(track.mediaStreamTrack)) {
          existingAudioTracks.forEach((t) => screenStream.removeTrack(t));
          screenStream.addTrack(track.mediaStreamTrack);
        }
        this.attachRemoteAudio(uId, track);
        this.callbacks.onRemoteScreenStream(uId, screenStream);
      } else {
        const cameraStream = this.getOrCreateRemoteStream(uId);
        const existingAudioTracks = cameraStream.getAudioTracks();
        if (track.mediaStreamTrack && !existingAudioTracks.includes(track.mediaStreamTrack)) {
          existingAudioTracks.forEach((t) => cameraStream.removeTrack(t));
          cameraStream.addTrack(track.mediaStreamTrack);
        }
        this.attachRemoteAudio(uId, track);
        this.callbacks.onRemoteStream(uId, cameraStream);
      }
    }

    this.connectionStates.set(uId, 'connected');
    this.callbacks.onConnectionStateChange(uId, 'connected');
  }

  attachRemoteAudio(userId, track) {
    try {
      if (typeof document === 'undefined') return;
      if (!this.audioElements.has(track.sid)) {
        const el = track.attach();
        el.id = `ms-lk-audio-${userId}-${track.sid}`;
        el.style.display = 'none';
        document.body.appendChild(el);
        this.audioElements.set(track.sid, el);
      }
    } catch (err) {
      console.warn('[LiveKit] Remote audio element attach failed:', err);
    }
  }

  detachRemoteAudio(trackSid) {
    const el = this.audioElements.get(trackSid);
    if (el) {
      try {
        el.pause();
        el.srcObject = null;
        el.remove();
      } catch (err) {
        console.warn('[LiveKit] Remote audio element detach warning:', err);
      }
      this.audioElements.delete(trackSid);
    }
  }

  updateLocalStream() {
    if (!this.localStream) {
      this.localStream = new MediaStream();
    }

    const camPub = this.room?.localParticipant?.getTrackPublication(Track.Source.Camera);
    const micPub = this.room?.localParticipant?.getTrackPublication(Track.Source.Microphone);

    // Synchronize video tracks
    const currentVideoTracks = this.localStream.getVideoTracks();
    if (camPub?.track?.mediaStreamTrack) {
      if (!currentVideoTracks.includes(camPub.track.mediaStreamTrack)) {
        currentVideoTracks.forEach((t) => this.localStream.removeTrack(t));
        this.localStream.addTrack(camPub.track.mediaStreamTrack);
      }
    } else {
      currentVideoTracks.forEach((t) => this.localStream.removeTrack(t));
    }

    // Synchronize audio tracks
    const currentAudioTracks = this.localStream.getAudioTracks();
    if (micPub?.track?.mediaStreamTrack) {
      if (!currentAudioTracks.includes(micPub.track.mediaStreamTrack)) {
        currentAudioTracks.forEach((t) => this.localStream.removeTrack(t));
        this.localStream.addTrack(micPub.track.mediaStreamTrack);
      }
    } else {
      currentAudioTracks.forEach((t) => this.localStream.removeTrack(t));
    }

    this.callbacks.onLocalStream(this.localStream);
    return this.localStream;
  }

  /**
   * Connect to LiveKit SFU Room
   */
  async connect(url, token, options = {}) {
    if (this.room && this.room.state === 'connected') {
      return this.room;
    }

    const { audioDeviceId, videoDeviceId, ...roomOptions } = options;

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(audioDeviceId ? { deviceId: audioDeviceId } : {}),
      },
      videoCaptureDefaults: {
        resolution: VideoPresets.h720.resolution,
        ...(videoDeviceId ? { deviceId: videoDeviceId } : {}),
      },
      ...roomOptions,
    });

    this.room = room;

    // Room connection state listeners
    this.callbacks.onRoomConnectionStateChange('connecting');

    room.on(RoomEvent.Connected, () => {
      this.callbacks.onRoomConnectionStateChange('connected');
    });

    room.on(RoomEvent.Reconnecting, () => {
      this.callbacks.onRoomConnectionStateChange('reconnecting');
    });

    room.on(RoomEvent.Reconnected, () => {
      this.callbacks.onRoomConnectionStateChange('connected');
    });

    room.on(RoomEvent.Disconnected, (reason) => {
      this.activeSpeakerIds.clear();
      this.callbacks.onActiveSpeakersChange([], false);
      this.callbacks.onRoomConnectionStateChange('disconnected', reason);
      if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
        this.callbacks.onParticipantRemoved(reason);
      }
    });

    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      const normalized = state === 'signalReconnecting' ? 'reconnecting' : state;
      this.callbacks.onRoomConnectionStateChange(normalized);
    });

    // LiveKit active speaker detection (local + remote)
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers = []) => {
      const nextSpeakerIds = [];
      let localSpeaking = false;

      for (const speaker of speakers) {
        if (speaker?.isLocal) {
          localSpeaking = true;
        }
        const id = this.resolveParticipantId(speaker);
        if (id && !nextSpeakerIds.includes(id)) {
          nextSpeakerIds.push(id);
        }
      }

      this.activeSpeakerIds = new Set(nextSpeakerIds);
      this.callbacks.onActiveSpeakersChange(nextSpeakerIds, localSpeaking);
    });

    // Remote participant lifecycle
    room.on(RoomEvent.ParticipantConnected, (participant) => {
      const uId = this.resolveParticipantId(participant);
      if (!uId) return;
      this.connectionStates.set(uId, 'connected');
      this.callbacks.onConnectionStateChange(uId, 'connected');
      this.callbacks.onParticipantConnected(participant);
    });

    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      const uId = this.resolveParticipantId(participant);
      if (!uId) return;
      this.connectionStates.delete(uId);
      this.remoteStreams.delete(uId);
      this.remoteScreenStreams.delete(uId);

      if (this.activeSpeakerIds.delete(uId)) {
        const localSpeaking = Boolean(this.room?.localParticipant?.isSpeaking);
        this.callbacks.onActiveSpeakersChange(
          Array.from(this.activeSpeakerIds),
          localSpeaking
        );
      }

      // Clean up audio elements associated with participant
      participant.trackPublications?.forEach((pub) => {
        if (pub.trackSid) {
          this.detachRemoteAudio(pub.trackSid);
        }
      });

      this.callbacks.onRemoteScreenStream(uId, null);
      this.callbacks.onRemoteStreamRemove(uId);
      this.callbacks.onConnectionStateChange(uId, 'disconnected');
      this.callbacks.onParticipantDisconnected(participant);
    });

    // Remote track subscription events
    room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      this.handleRemoteTrackAdded(track, publication, participant);
    });

    room.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      const uId = this.resolveParticipantId(participant);
      if (!uId) return;
      const source = publication?.source ?? track.source;

      if (track.kind === Track.Kind.Audio && track.sid) {
        this.detachRemoteAudio(track.sid);
      }

      if (
        source === Track.Source.ScreenShare ||
        source === Track.Source.ScreenShareAudio
      ) {
        const screenStream = this.remoteScreenStreams.get(uId);
        if (screenStream && track.mediaStreamTrack) {
          screenStream.removeTrack(track.mediaStreamTrack);
        }
        if (!screenStream || screenStream.getVideoTracks().length === 0) {
          this.remoteScreenStreams.delete(uId);
          this.callbacks.onRemoteScreenStream(uId, null);
        } else {
          this.callbacks.onRemoteScreenStream(uId, screenStream);
        }
        return;
      }

      const cameraStream = this.remoteStreams.get(uId);
      if (cameraStream && track.mediaStreamTrack) {
        cameraStream.removeTrack(track.mediaStreamTrack);
      }
      if (cameraStream) {
        this.callbacks.onRemoteStream(uId, cameraStream);
      }
    });

    room.on(RoomEvent.TrackMuted, (publication, participant) => {
      const uId = this.resolveParticipantId(participant);
      if (publication?.source === Track.Source.Microphone && uId) {
        if (this.activeSpeakerIds.delete(uId)) {
          const localSpeaking = participant?.isLocal
            ? false
            : Boolean(this.room?.localParticipant?.isSpeaking);
          this.callbacks.onActiveSpeakersChange(
            Array.from(this.activeSpeakerIds),
            localSpeaking
          );
        }
      }

      if (participant?.isLocal) {
        if (publication?.source === Track.Source.Microphone) {
          this.callbacks.onLocalTrackMutedChanged({ source: 'microphone', isMuted: true });
        }
        return;
      }
      const stream = uId ? this.remoteStreams.get(uId) : null;
      if (stream) {
        this.callbacks.onRemoteStream(uId, stream);
      }
    });

    room.on(RoomEvent.TrackUnmuted, (publication, participant) => {
      if (participant?.isLocal) {
        if (publication?.source === Track.Source.Microphone) {
          this.callbacks.onLocalTrackMutedChanged({ source: 'microphone', isMuted: false });
        }
        return;
      }
      const uId = this.resolveParticipantId(participant);
      const stream = uId ? this.remoteStreams.get(uId) : null;
      if (stream) {
        this.callbacks.onRemoteStream(uId, stream);
      }
    });

    // Local track published / unpublished
    room.on(RoomEvent.LocalTrackPublished, (publication) => {
      if (publication.source === Track.Source.ScreenShare) {
        const track = publication.track?.mediaStreamTrack;
        if (track) {
          this.screenStream = new MediaStream([track]);
          track.onended = () => {
            this.handleScreenShareEnded();
          };
          this.callbacks.onLocalScreenStream(this.screenStream);
        }
      } else {
        this.updateLocalStream();
      }
    });

    room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
      if (publication.source === Track.Source.ScreenShare) {
        if (this.screenStream) {
          this.screenStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // Ignore track stop error
            }
          });
          this.screenStream = null;
        }
        this.callbacks.onLocalScreenStream(null);
        this.callbacks.onScreenShareEnded();
      } else {
        this.updateLocalStream();
      }
    });

    // Connect to SFU
    try {
      await room.connect(url, token);
    } catch (err) {
      this.callbacks.onRoomConnectionStateChange('failed');
      throw err;
    }

    // Initial sync for any participants already present
    room.remoteParticipants?.forEach((participant) => {
      const uId = this.resolveParticipantId(participant);
      if (!uId) return;
      this.connectionStates.set(uId, 'connected');
      this.callbacks.onConnectionStateChange(uId, 'connected');

      participant.trackPublications?.forEach((pub) => {
        if (pub.isSubscribed && pub.track) {
          this.handleRemoteTrackAdded(pub.track, pub, participant);
        }
      });
    });

    if (Array.isArray(room.activeSpeakers) && room.activeSpeakers.length > 0) {
      const initialSpeakers = room.activeSpeakers
        .map((s) => this.resolveParticipantId(s))
        .filter(Boolean);
      const localSpeaking = room.activeSpeakers.some((s) => s?.isLocal);
      this.activeSpeakerIds = new Set(initialSpeakers);
      this.callbacks.onActiveSpeakersChange(initialSpeakers, localSpeaking);
    }

    return room;
  }

  /**
   * Start local camera and microphone publishing to LiveKit
   */
  async startLocalMedia({
    audio = true,
    video = true,
    audioDeviceId,
    videoDeviceId,
  } = {}) {
    if (!this.room || !this.room.localParticipant) {
      throw new Error('LiveKit room is not connected.');
    }

    // Try microphone
    if (audio) {
      try {
        await this.room.localParticipant.setMicrophoneEnabled(
          true,
          audioDeviceId ? { deviceId: audioDeviceId } : undefined
        );
      } catch (err) {
        console.warn('[LiveKit] Microphone initial enable warning:', err.message);
        this.callbacks.onError(err);
      }
    } else {
      try {
        if (this.room.localParticipant.getTrackPublication(Track.Source.Microphone)) {
          await this.room.localParticipant.setMicrophoneEnabled(false);
        }
      } catch (err) {
        console.warn('[LiveKit] Microphone initial disable warning:', err.message);
      }
    }

    // Try camera
    if (video) {
      try {
        await this.room.localParticipant.setCameraEnabled(
          true,
          videoDeviceId ? { deviceId: videoDeviceId } : undefined
        );
      } catch (err) {
        console.warn('[LiveKit] Camera initial enable warning:', err.message);
        this.callbacks.onError(err);
      }
    } else {
      try {
        if (this.room.localParticipant.getTrackPublication(Track.Source.Camera)) {
          await this.room.localParticipant.setCameraEnabled(false);
        }
      } catch (err) {
        console.warn('[LiveKit] Camera initial disable warning:', err.message);
      }
    }

    this.updateLocalStream();
    return this.localStream;
  }

  /**
   * Toggle microphone
   */
  async setMicrophoneEnabled(enabled) {
    if (!this.room?.localParticipant) return;
    try {
      await this.room.localParticipant.setMicrophoneEnabled(enabled);
      this.updateLocalStream();
    } catch (err) {
      console.error('[LiveKit] setMicrophoneEnabled error:', err);
      this.callbacks.onError(err);
      throw err;
    }
  }

  /**
   * Toggle camera
   */
  async setCameraEnabled(enabled) {
    if (!this.room?.localParticipant) return;
    try {
      await this.room.localParticipant.setCameraEnabled(enabled);
      this.updateLocalStream();
    } catch (err) {
      console.error('[LiveKit] setCameraEnabled error:', err);
      this.callbacks.onError(err);
      throw err;
    }
  }

  /**
   * Start screen sharing
   */
  async startScreenShare() {
    if (!this.room?.localParticipant) {
      throw new Error('Not connected to LiveKit room.');
    }

    try {
      const pub = await this.room.localParticipant.setScreenShareEnabled(true);
      const track =
        pub?.track?.mediaStreamTrack ||
        this.room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track
          ?.mediaStreamTrack;

      if (track) {
        this.screenStream = new MediaStream([track]);
        track.onended = () => {
          this.handleScreenShareEnded();
        };
        this.callbacks.onLocalScreenStream(this.screenStream);
      }
      return this.screenStream;
    } catch (err) {
      console.error('[LiveKit] startScreenShare error:', err);
      this.callbacks.onError(err);
      throw err;
    }
  }

  /**
   * Stop screen sharing without allowing a stalled WebRTC renegotiation to hang the UI
   */
  async stopScreenShare() {
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore track stop error
        }
      });
      this.screenStream = null;
    }

    const lp = this.room?.localParticipant;
    if (lp) {
      [Track.Source.ScreenShare, Track.Source.ScreenShareAudio].forEach((source) => {
        const pub = lp.getTrackPublication(source);
        const mediaTrack = pub?.track?.mediaStreamTrack;
        if (mediaTrack) {
          try {
            mediaTrack.stop();
          } catch {
            // Ignore track stop error
          }
        }
      });
    }

    this.callbacks.onLocalScreenStream(null);

    if (lp) {
      try {
        await Promise.race([
          lp.setScreenShareEnabled(false),
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      } catch (err) {
        console.warn('[LiveKit] stopScreenShare error:', err);
      }
    }
  }

  handleScreenShareEnded() {
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore track stop error
        }
      });
      this.screenStream = null;
    }
    if (this.room?.localParticipant) {
      this.room.localParticipant.setScreenShareEnabled(false).catch(() => {});
    }
    this.callbacks.onLocalScreenStream(null);
    this.callbacks.onScreenShareEnded();
  }

  /**
   * Complete cleanup on leave or meeting end
   */
  cleanup() {
    // 1. Stop local screen stream
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      this.screenStream = null;
    }

    // 2. Stop local camera/audio stream
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      this.localStream = null;
    }

    // 3. Detach and remove all audio elements
    this.audioElements.forEach((el) => {
      try {
        el.pause();
        el.srcObject = null;
        el.remove();
      } catch {
        // Ignore
      }
    });
    this.audioElements.clear();

    // 4. Disconnect LiveKit room
    if (this.room) {
      try {
        this.room.disconnect(true);
      } catch {
        // Ignore
      }
      this.room = null;
    }

    // 5. Clear participant maps
    this.remoteStreams.clear();
    this.remoteScreenStreams.clear();
    this.connectionStates.clear();
    this.activeSpeakerIds.clear();
  }
}

export const livekitService = new LiveKitService();
