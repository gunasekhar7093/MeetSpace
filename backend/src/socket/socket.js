import { Server } from 'socket.io';
import { socketAuthMiddleware } from './socket.middleware.js';
import { registerSocketHandlers } from './socket.handlers.js';
import {
  getMeetingRoomName,
  getWaitingRoomName,
  presenceManager,
} from './socket.utils.js';

let ioInstance = null;

export function initSocket(httpServer) {
  const allowedOrigin = process.env.FRONTEND_URL || 'http://localhost:5173';

  ioInstance = new Server(httpServer, {
    cors: {
      origin: allowedOrigin,
      credentials: true,
      methods: ['GET', 'POST'],
    },
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  ioInstance.use(socketAuthMiddleware);

  ioInstance.on('connection', (socket) => {
    registerSocketHandlers(ioInstance, socket);
  });

  return ioInstance;
}

export function getIO() {
  return ioInstance;
}

export function closeSocket() {
  if (ioInstance) {
    ioInstance.close();
    ioInstance = null;
  }
}

/**
 * Broadcasts meeting ended notification to all connected participants in the meeting room
 * after the database status has been updated to 'ended'.
 */
export function notifyMeetingEnded(meetingId, summary = null) {
  if (!ioInstance || !meetingId) return;

  const mId = String(meetingId).trim().toLowerCase();
  const roomName = getMeetingRoomName(mId);
  const waitingRoomName = getWaitingRoomName(mId);

  const payload = {
    meetingId: mId,
    endedAt: summary?.endedAt || new Date().toISOString(),
    summary,
  };

  ioInstance.to(roomName).emit('meeting:ended', payload);
  ioInstance.to(waitingRoomName).emit('meeting:ended', payload);

  presenceManager.removeRoom(mId);
}

/**
 * Broadcasts meeting cancelled notification to all connected participants in the meeting room
 * after the database status has been updated to 'cancelled'.
 */
export function notifyMeetingCancelled(meetingId) {
  if (!ioInstance || !meetingId) return;

  const mId = String(meetingId).trim().toLowerCase();
  const roomName = getMeetingRoomName(mId);
  const waitingRoomName = getWaitingRoomName(mId);

  const payload = {
    meetingId: mId,
    cancelledAt: new Date().toISOString(),
  };

  ioInstance.to(roomName).emit('meeting:cancelled', payload);
  ioInstance.to(waitingRoomName).emit('meeting:cancelled', payload);

  presenceManager.removeRoom(mId);
}

/**
 * Broadcasts updated meeting moderation settings (e.g., isLocked, waitingRoomEnabled)
 * to active participants and waiting room sockets.
 */
export function notifyMeetingSettingsUpdated(meetingId, settings = {}) {
  if (!ioInstance || !meetingId) return;

  const mId = String(meetingId).trim().toLowerCase();
  const roomName = getMeetingRoomName(mId);
  const waitingRoomName = getWaitingRoomName(mId);
  const payload = {
    meetingId: mId,
    settings,
  };

  ioInstance.to(roomName).emit('meeting:settings-updated', payload);
  ioInstance.to(waitingRoomName).emit('meeting:settings-updated', payload);
}

/**
 * Notifies all connected host sockets of updated pending waiting-room participants.
 */
export function notifyWaitingRoomUpdated(meetingId, hostId, waitingParticipants = []) {
  if (!ioInstance || !meetingId || !hostId) return;

  const mId = String(meetingId).trim().toLowerCase();
  const hostSockets = presenceManager.getUserSockets(mId, hostId);
  const payload = {
    meetingId: mId,
    waitingParticipants,
  };

  for (const sId of hostSockets) {
    ioInstance.to(sId).emit('waiting-room:updated', payload);
  }
}

/**
 * Delivers waiting-room admission or rejection decision to all tabs of that waiting user.
 */
export function notifyWaitingParticipantDecision(
  meetingId,
  userId,
  approved,
  { meeting = null, message = '' } = {}
) {
  if (!ioInstance || !meetingId || !userId) return;

  const mId = String(meetingId).trim().toLowerCase();
  const userWaitingRoom = getWaitingRoomName(mId, userId);
  const meetingWaitingRoom = getWaitingRoomName(mId);

  if (approved) {
    ioInstance.to(userWaitingRoom).emit('waiting-room:approved', {
      meetingId: mId,
      meeting,
    });
  } else {
    ioInstance.to(userWaitingRoom).emit('waiting-room:rejected', {
      meetingId: mId,
      message: message || 'Your request to join this meeting was declined by the host.',
    });
  }

  const roomSockets = ioInstance.sockets.adapter.rooms.get(userWaitingRoom);
  if (roomSockets) {
    for (const sId of Array.from(roomSockets)) {
      const sock = ioInstance.sockets.sockets.get(sId);
      if (sock) {
        sock.leave(userWaitingRoom);
        sock.leave(meetingWaitingRoom);
        if (sock.waitingMeetingId === mId) {
          sock.waitingMeetingId = null;
        }
      }
    }
  }
}

/**
 * Broadcasts host-enforced mute state across the meeting room and notifies the affected user.
 */
export function notifyParticipantMuted(
  meetingId,
  userId,
  { isMuted = true, mutedByHost = true, message = 'The host muted your microphone.' } = {}
) {
  if (!ioInstance || !meetingId || !userId) return;

  const mId = String(meetingId).trim().toLowerCase();
  const uId = String(userId);
  presenceManager.updateMediaState(mId, uId, { isMuted });

  const roomName = getMeetingRoomName(mId);
  ioInstance.to(roomName).emit('participant:media-state', {
    meetingId: mId,
    userId: uId,
    isMuted,
    mutedByHost,
  });

  const userSockets = presenceManager.getUserSockets(mId, uId);
  for (const sId of userSockets) {
    ioInstance.to(sId).emit('host:muted', {
      meetingId: mId,
      isMuted,
      message,
    });
  }
}

/**
 * Disconnects all Socket.IO sessions (and waiting-room sockets) for a host-removed user
 * and broadcasts participant removal to the remaining room attendees.
 */
export function notifyParticipantRemoved(
  meetingId,
  userId,
  message = 'You were removed from this meeting by the host.'
) {
  if (!ioInstance || !meetingId || !userId) return;

  const mId = String(meetingId).trim().toLowerCase();
  const uId = String(userId);
  const roomName = getMeetingRoomName(mId);
  const waitingRoom = getWaitingRoomName(mId);
  const userWaitingRoom = getWaitingRoomName(mId, uId);

  const { removed, socketIds, screenShareEnded, user } =
    presenceManager.removeUser(mId, uId);

  const targetSocketIds = new Set(socketIds);
  const waitingRoomSet = ioInstance.sockets.adapter.rooms.get(userWaitingRoom);
  if (waitingRoomSet) {
    for (const sId of waitingRoomSet) {
      targetSocketIds.add(sId);
    }
  }

  for (const sId of targetSocketIds) {
    const sock = ioInstance.sockets.sockets.get(sId);
    if (!sock) continue;
    sock.emit('participant:removed', {
      meetingId: mId,
      userId: uId,
      message,
    });
    sock.leave(roomName);
    sock.leave(waitingRoom);
    sock.leave(userWaitingRoom);
    if (sock.currentMeetingId === mId) {
      sock.currentMeetingId = null;
    }
    if (sock.waitingMeetingId === mId) {
      sock.waitingMeetingId = null;
    }
  }

  if (screenShareEnded) {
    ioInstance.to(roomName).emit('participant:screenshare-state', {
      meetingId: mId,
      userId: uId,
      userName: user?.name || 'Participant',
      isSharing: false,
    });
  }

  if (removed && user) {
    ioInstance.to(roomName).emit('participant:left', {
      meetingId: mId,
      userId: uId,
      removedByHost: true,
      user,
    });
  }
}


