import * as meetingService from '../services/meeting.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  notifyMeetingCancelled,
  notifyMeetingEnded,
  notifyMeetingSettingsUpdated,
  notifyParticipantMuted,
  notifyParticipantRemoved,
  notifyWaitingParticipantDecision,
  notifyWaitingRoomUpdated,
} from '../socket/socket.js';

export const createMeeting = asyncHandler(async (req, res) => {
  const result = await meetingService.createMeeting(req.userId, req.body);

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Meeting created successfully.',
    data: result,
  });
});

export const listMeetings = asyncHandler(async (req, res) => {
  const result = await meetingService.listMeetings(req.userId, req.query);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Meetings retrieved successfully.',
    data: result,
  });
});

export const getMeetingHistory = asyncHandler(async (req, res) => {
  const result = await meetingService.getMeetingHistory(req.userId, req.query);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Meeting history retrieved successfully.',
    data: result,
  });
});

export const getMeetingDetails = asyncHandler(async (req, res) => {
  const result = await meetingService.getMeetingDetails(
    req.params.meetingId,
    req.userId
  );

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Meeting details retrieved successfully.',
    data: result,
  });
});

export const joinMeeting = asyncHandler(async (req, res) => {
  const result = await meetingService.joinMeeting(req.params.meetingId, req.userId);

  if (result.participant?.status === 'waiting' && result.hostId) {
    notifyWaitingRoomUpdated(
      req.params.meetingId,
      result.hostId,
      result.waitingParticipants || []
    );
  }

  return sendSuccess(res, {
    statusCode: 200,
    message:
      result.participant.status === 'waiting'
        ? 'You are in the waiting room awaiting host approval.'
        : result.participant.alreadyJoined
        ? 'You are already in this meeting.'
        : 'Joined meeting successfully.',
    data: {
      meeting: result.meeting,
      participant: result.participant,
    },
  });
});

export const leaveMeeting = asyncHandler(async (req, res) => {
  const result = await meetingService.leaveMeeting(req.params.meetingId, req.userId);

  if (result.wasWaiting && result.hostId) {
    notifyWaitingRoomUpdated(
      req.params.meetingId,
      result.hostId,
      result.waitingParticipants || []
    );
  }

  return sendSuccess(res, {
    statusCode: 200,
    message: result.participant.alreadyLeft
      ? 'You have already left this meeting.'
      : 'Left meeting successfully.',
    data: {
      meetingId: result.meetingId,
      status: result.status,
      participant: result.participant,
    },
  });
});

export const endMeeting = asyncHandler(async (req, res) => {
  const result = await meetingService.endMeeting(req.params.meetingId, req.userId);
  notifyMeetingEnded(req.params.meetingId, result.summary);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Meeting ended successfully.',
    data: result,
  });
});

export const updateMeeting = asyncHandler(async (req, res) => {
  const result = await meetingService.updateMeeting(
    req.params.meetingId,
    req.userId,
    req.body
  );

  if (req.body?.settings && result.meeting?.settings) {
    notifyMeetingSettingsUpdated(req.params.meetingId, result.meeting.settings);
  }

  if (Array.isArray(result.admittedWaitingUserIds) && result.admittedWaitingUserIds.length > 0) {
    for (const admittedId of result.admittedWaitingUserIds) {
      notifyWaitingParticipantDecision(req.params.meetingId, admittedId, true, {
        meeting: result.meeting,
      });
    }
    if (result.hostId) {
      notifyWaitingRoomUpdated(
        req.params.meetingId,
        result.hostId,
        result.waitingParticipants || []
      );
    }
  }

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Meeting updated successfully.',
    data: { meeting: result.meeting },
  });
});

export const getWaitingParticipants = asyncHandler(async (req, res) => {
  const result = await meetingService.getWaitingParticipants(
    req.params.meetingId,
    req.userId
  );

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Waiting room participants retrieved.',
    data: result,
  });
});

export const approveWaitingParticipant = asyncHandler(async (req, res) => {
  const result = await meetingService.approveWaitingParticipant(
    req.params.meetingId,
    req.userId,
    req.params.participantId
  );

  notifyWaitingParticipantDecision(req.params.meetingId, req.params.participantId, true, {
    meeting: result.meeting,
  });
  notifyWaitingRoomUpdated(
    req.params.meetingId,
    req.userId,
    result.waitingParticipants || []
  );

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Participant admitted to meeting.',
    data: result,
  });
});

export const rejectWaitingParticipant = asyncHandler(async (req, res) => {
  const result = await meetingService.rejectWaitingParticipant(
    req.params.meetingId,
    req.userId,
    req.params.participantId
  );

  notifyWaitingParticipantDecision(req.params.meetingId, req.params.participantId, false, {
    message: 'Your request to join this meeting was declined by the host.',
  });
  notifyWaitingRoomUpdated(
    req.params.meetingId,
    req.userId,
    result.waitingParticipants || []
  );

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Participant request declined.',
    data: result,
  });
});

export const muteParticipant = asyncHandler(async (req, res) => {
  const result = await meetingService.muteParticipantByHost(
    req.params.meetingId,
    req.userId,
    req.params.participantId
  );

  notifyParticipantMuted(req.params.meetingId, req.params.participantId, {
    isMuted: true,
    mutedByHost: true,
    message: 'The host muted your microphone.',
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: result.hadAudioTrack
      ? 'Participant microphone muted.'
      : 'Participant microphone is muted (no active audio track published).',
    data: result,
  });
});

export const muteAllParticipants = asyncHandler(async (req, res) => {
  const result = await meetingService.muteAllByHost(
    req.params.meetingId,
    req.userId
  );

  for (const mutedId of result.mutedUserIds) {
    notifyParticipantMuted(req.params.meetingId, mutedId, {
      isMuted: true,
      mutedByHost: true,
      message: 'The host muted all participants.',
    });
  }

  return sendSuccess(res, {
    statusCode: 200,
    message:
      result.failedUserIds.length > 0
        ? `Muted ${result.mutedUserIds.length} participant(s), ${result.failedUserIds.length} failed.`
        : 'All other participants muted successfully.',
    data: result,
  });
});

export const removeParticipant = asyncHandler(async (req, res) => {
  const result = await meetingService.removeParticipantByHost(
    req.params.meetingId,
    req.userId,
    req.params.participantId
  );

  notifyParticipantRemoved(
    req.params.meetingId,
    req.params.participantId,
    'You were removed from this meeting by the host.'
  );
  notifyWaitingRoomUpdated(
    req.params.meetingId,
    req.userId,
    result.waitingParticipants || []
  );

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Participant removed from the meeting.',
    data: result,
  });
});

export const cancelMeeting = asyncHandler(async (req, res) => {
  const result = await meetingService.cancelMeeting(req.params.meetingId, req.userId);
  notifyMeetingCancelled(req.params.meetingId);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Meeting cancelled successfully.',
    data: result,
  });
});

