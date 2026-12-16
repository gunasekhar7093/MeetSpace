import { Router } from 'express';
import * as meetingController from '../controllers/meeting.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { validateRequest } from '../middleware/validate.middleware.js';
import {
  meetingCreationLimiter,
  meetingJoinLimiter,
} from '../middleware/rateLimit.middleware.js';
import {
  createMeetingValidator,
  listMeetingsValidator,
  meetingHistoryValidator,
  meetingIdParamValidator,
  participantActionValidator,
  updateMeetingValidator,
} from '../validators/meeting.validator.js';

const router = Router();

router.use(authenticate);

router.post(
  '/',
  meetingCreationLimiter,
  createMeetingValidator,
  validateRequest,
  meetingController.createMeeting
);
router.get('/', listMeetingsValidator, validateRequest, meetingController.listMeetings);
router.get(
  '/history',
  meetingHistoryValidator,
  validateRequest,
  meetingController.getMeetingHistory
);

router.get(
  '/:meetingId',
  meetingIdParamValidator,
  validateRequest,
  meetingController.getMeetingDetails
);
router.patch(
  '/:meetingId',
  updateMeetingValidator,
  validateRequest,
  meetingController.updateMeeting
);
router.delete(
  '/:meetingId',
  meetingIdParamValidator,
  validateRequest,
  meetingController.cancelMeeting
);

router.post(
  '/:meetingId/join',
  meetingJoinLimiter,
  meetingIdParamValidator,
  validateRequest,
  meetingController.joinMeeting
);
router.post(
  '/:meetingId/leave',
  meetingIdParamValidator,
  validateRequest,
  meetingController.leaveMeeting
);
router.post(
  '/:meetingId/end',
  meetingIdParamValidator,
  validateRequest,
  meetingController.endMeeting
);
router.get(
  '/:meetingId/waiting',
  meetingIdParamValidator,
  validateRequest,
  meetingController.getWaitingParticipants
);
router.post(
  '/:meetingId/waiting/:participantId/approve',
  participantActionValidator,
  validateRequest,
  meetingController.approveWaitingParticipant
);
router.post(
  '/:meetingId/waiting/:participantId/reject',
  participantActionValidator,
  validateRequest,
  meetingController.rejectWaitingParticipant
);
router.post(
  '/:meetingId/participants/mute-all',
  meetingIdParamValidator,
  validateRequest,
  meetingController.muteAllParticipants
);
router.post(
  '/:meetingId/participants/:participantId/mute',
  participantActionValidator,
  validateRequest,
  meetingController.muteParticipant
);
router.post(
  '/:meetingId/participants/:participantId/remove',
  participantActionValidator,
  validateRequest,
  meetingController.removeParticipant
);

export default router;

