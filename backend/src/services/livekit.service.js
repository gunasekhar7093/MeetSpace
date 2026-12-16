import { AccessToken, RoomServiceClient, TrackSource, TrackType } from 'livekit-server-sdk';
import Meeting from '../models/Meeting.model.js';
import { ApiError } from '../utils/ApiError.js';
import { isValidMeetingId } from '../socket/socket.utils.js';

const SCHEDULED_JOIN_WINDOW_MS = 15 * 60 * 1000;

let customRoomServiceClientFactory = null;

export function setRoomServiceClientFactory(factory) {
  customRoomServiceClientFactory = typeof factory === 'function' ? factory : null;
}

export function resetRoomServiceClientFactory() {
  customRoomServiceClientFactory = null;
}

export function resolveLiveKitHttpUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  if (url.startsWith('wss://')) return `https://${url.slice(6)}`;
  if (url.startsWith('ws://')) return `http://${url.slice(5)}`;
  return url;
}

export function getRoomServiceClient() {
  if (customRoomServiceClientFactory) {
    return customRoomServiceClientFactory();
  }

  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const livekitUrl = resolveLiveKitHttpUrl(process.env.LIVEKIT_URL || 'ws://127.0.0.1:7880');

  if (!apiKey || !apiSecret) {
    throw new ApiError(500, 'LiveKit SFU credentials are not configured on the server.');
  }

  return new RoomServiceClient(livekitUrl, apiKey, apiSecret);
}

function isLiveKitNotFoundError(err) {
  const status = err?.status || err?.statusCode || err?.response?.status;
  const message = String(err?.message || '').toLowerCase();
  return (
    status === 404 ||
    message.includes('not found') ||
    message.includes('does not exist') ||
    message.includes('no such room') ||
    message.includes('participant is not present')
  );
}

function isMicrophoneTrack(track) {
  if (!track) return false;
  if (track.source === TrackSource.SCREEN_SHARE_AUDIO) return false;
  return (
    track.source === TrackSource.MICROPHONE ||
    track.type === TrackType.AUDIO ||
    track.type === 'AUDIO' ||
    track.type === 0
  );
}

function getIdString(entity) {
  if (!entity) return '';
  return String(entity._id || entity);
}

export async function generateLiveKitToken({ meetingId, user }) {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const livekitUrl = process.env.LIVEKIT_URL || 'ws://127.0.0.1:7880';

  if (!apiKey || !apiSecret) {
    throw new ApiError(500, 'LiveKit SFU credentials are not configured on the server.');
  }

  if (!isValidMeetingId(meetingId)) {
    throw new ApiError(400, 'Invalid Meeting ID format.');
  }

  const normalizedMeetingId = String(meetingId).trim().toLowerCase();
  const meeting = await Meeting.findOne({ meetingId: normalizedMeetingId });

  if (!meeting) {
    throw new ApiError(404, 'Meeting not found.');
  }

  if (meeting.status === 'cancelled') {
    throw new ApiError(400, 'This meeting has been cancelled.');
  }

  if (meeting.status === 'ended') {
    throw new ApiError(400, 'This meeting has already ended.');
  }

  const now = new Date();
  if (meeting.status === 'scheduled') {
    const scheduledMs = meeting.scheduledAt ? meeting.scheduledAt.getTime() : 0;
    if (scheduledMs - now.getTime() > SCHEDULED_JOIN_WINDOW_MS) {
      throw new ApiError(
        400,
        'This scheduled meeting is not yet open for joining. Joining opens 15 minutes before the scheduled start time.'
      );
    }
  }

  const userId = getIdString(user.id || user._id);
  const isHost = getIdString(meeting.host) === userId;
  const participantEntry = meeting.participants.find(
    (p) => getIdString(p.user) === userId
  );

  if (!isHost) {
    if (!participantEntry) {
      throw new ApiError(
        403,
        'You are not an authorized participant in this meeting. Please join the meeting first.'
      );
    }
    if (participantEntry.status === 'waiting') {
      throw new ApiError(
        403,
        'You are in the waiting room. Media access is granted only after host approval.'
      );
    }
    if (participantEntry.status === 'rejected') {
      throw new ApiError(
        403,
        'Your request to join this meeting was declined by the host.'
      );
    }
    if (participantEntry.status === 'removed') {
      throw new ApiError(
        403,
        'You were removed from this meeting by the host.'
      );
    }
    if (participantEntry.status !== 'joined') {
      throw new ApiError(
        403,
        'You must join the meeting before requesting a media token.'
      );
    }
  }

  const activeCount = meeting.participants.filter((p) => p.status === 'joined').length;
  const limit = meeting.settings?.participantLimit ?? 50;

  if (!isHost && activeCount > limit) {
    throw new ApiError(403, 'Meeting has reached its maximum participant limit.');
  }

  const canPublish = isHost || meeting.settings?.allowParticipantScreenShare !== false;
  const canPublishData = meeting.settings?.chatEnabled !== false;

  const at = new AccessToken(apiKey, apiSecret, {
    identity: userId,
    name: user.name || 'Participant',
    metadata: JSON.stringify({
      userId,
      role: user.role || 'user',
      isHost,
      avatar: user.avatar || null,
    }),
    ttl: '6h',
  });

  at.addGrant({
    roomJoin: true,
    room: meeting.meetingId,
    canPublish: true,
    canSubscribe: true,
    canPublishData,
  });

  const token = await at.toJwt();

  return {
    token,
    url: livekitUrl,
    meetingId: meeting.meetingId,
    isHost,
  };
}

/**
 * Mutes all unmuted microphone audio tracks published by a specific LiveKit participant.
 */
export async function muteParticipantAudioTracks(meetingId, targetUserId) {
  const room = String(meetingId).trim().toLowerCase();
  const identity = String(targetUserId);
  const client = getRoomServiceClient();

  let participants = [];
  try {
    participants = await client.listParticipants(room);
  } catch (err) {
    if (isLiveKitNotFoundError(err)) {
      return { inLiveKitRoom: false, hadAudioTrack: false, trackMutedCount: 0 };
    }
    throw new ApiError(502, err?.message || 'Unable to query LiveKit room participants.');
  }

  const target = participants.find((p) => String(p.identity) === identity);
  if (!target) {
    return { inLiveKitRoom: false, hadAudioTrack: false, trackMutedCount: 0 };
  }

  const audioTracks = (target.tracks || []).filter(isMicrophoneTrack);
  let trackMutedCount = 0;

  for (const track of audioTracks) {
    if (!track.muted && track.sid) {
      try {
        await client.mutePublishedTrack(room, identity, track.sid, true);
        trackMutedCount += 1;
      } catch (err) {
        if (!isLiveKitNotFoundError(err)) {
          throw new ApiError(502, err?.message || 'Failed to mute participant microphone on LiveKit.');
        }
      }
    }
  }

  return {
    inLiveKitRoom: true,
    hadAudioTrack: audioTracks.length > 0,
    trackMutedCount,
  };
}

/**
 * Mutes published microphone tracks for all LiveKit participants except the host.
 */
export async function muteAllAudioTracks(meetingId, hostUserId) {
  const room = String(meetingId).trim().toLowerCase();
  const hostIdentity = String(hostUserId);
  const client = getRoomServiceClient();

  let participants = [];
  try {
    participants = await client.listParticipants(room);
  } catch (err) {
    if (isLiveKitNotFoundError(err)) {
      return { mutedIdentities: [], failedIdentities: [], trackMutedCount: 0 };
    }
    throw new ApiError(502, err?.message || 'Unable to query LiveKit room participants.');
  }

  const mutedIdentities = [];
  const failedIdentities = [];
  let trackMutedCount = 0;

  for (const participant of participants) {
    const identity = String(participant.identity);
    if (identity === hostIdentity) {
      continue;
    }

    const audioTracks = (participant.tracks || []).filter(isMicrophoneTrack);
    let participantFailed = false;

    for (const track of audioTracks) {
      if (!track.muted && track.sid) {
        try {
          await client.mutePublishedTrack(room, identity, track.sid, true);
          trackMutedCount += 1;
        } catch (err) {
          if (!isLiveKitNotFoundError(err)) {
            participantFailed = true;
          }
        }
      }
    }

    if (participantFailed) {
      failedIdentities.push(identity);
    } else {
      mutedIdentities.push(identity);
    }
  }

  return { mutedIdentities, failedIdentities, trackMutedCount };
}

/**
 * Disconnects a participant from the LiveKit room using RoomServiceClient.
 */
export async function removeLiveKitParticipant(meetingId, targetUserId) {
  const room = String(meetingId).trim().toLowerCase();
  const identity = String(targetUserId);
  const client = getRoomServiceClient();

  try {
    await client.removeParticipant(room, identity);
    return { removedFromLiveKit: true };
  } catch (err) {
    if (isLiveKitNotFoundError(err)) {
      return { removedFromLiveKit: false };
    }
    throw new ApiError(502, err?.message || 'Failed to disconnect participant from LiveKit room.');
  }
}

