import apiClient from './apiClient';

const inFlightJoinRequests = new Map();

export const meetingService = {
  apiClient,

  async createMeeting(payload) {
    const response = await apiClient.post('/meetings', {
      title: payload.title,
      description: payload.description || '',
      isInstant: Boolean(payload.isInstant),
      ...(payload.isInstant ? {} : { scheduledAt: payload.scheduledAt }),
      ...(payload.settings ? { settings: payload.settings } : {}),
    });
    return response.data?.meeting;
  },

  async getMeetings(params = {}) {
    const response = await apiClient.get('/meetings', { params });
    return {
      meetings: response.data?.meetings || [],
      pagination: response.data?.pagination || {
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    };
  },

  async getMeetingDetails(meetingId) {
    const response = await apiClient.get(`/meetings/${encodeURIComponent(meetingId)}`);
    return response.data?.meeting;
  },

  async joinMeeting(meetingId) {
    const normalizedId = String(meetingId || '').trim().toLowerCase();
    if (inFlightJoinRequests.has(normalizedId)) {
      return inFlightJoinRequests.get(normalizedId);
    }

    const requestPromise = apiClient
      .post(`/meetings/${encodeURIComponent(meetingId)}/join`, {})
      .then((response) => response.data)
      .finally(() => {
        inFlightJoinRequests.delete(normalizedId);
      });

    inFlightJoinRequests.set(normalizedId, requestPromise);
    return requestPromise;
  },

  async leaveMeeting(meetingId) {
    const response = await apiClient.post(
      `/meetings/${encodeURIComponent(meetingId)}/leave`,
      {}
    );
    return response.data;
  },

  async endMeeting(meetingId) {
    const response = await apiClient.post(
      `/meetings/${encodeURIComponent(meetingId)}/end`,
      {}
    );
    return response.data;
  },

  async updateMeeting(meetingId, updates) {
    const response = await apiClient.patch(
      `/meetings/${encodeURIComponent(meetingId)}`,
      updates
    );
    return response.data?.meeting;
  },

  async cancelMeeting(meetingId) {
    const response = await apiClient.delete(
      `/meetings/${encodeURIComponent(meetingId)}`
    );
    return response.data?.meeting;
  },

  async getMeetingHistory(params = {}) {
    const response = await apiClient.get('/meetings/history', { params });
    return {
      history: response.data?.history || [],
      pagination: response.data?.pagination || {
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    };
  },

  async getWaitingParticipants(meetingId) {
    const response = await apiClient.get(
      `/meetings/${encodeURIComponent(meetingId)}/waiting`
    );
    return response.data?.waitingParticipants || [];
  },

  async approveWaitingParticipant(meetingId, participantId) {
    const response = await apiClient.post(
      `/meetings/${encodeURIComponent(meetingId)}/waiting/${encodeURIComponent(
        participantId
      )}/approve`,
      {}
    );
    return response.data;
  },

  async rejectWaitingParticipant(meetingId, participantId) {
    const response = await apiClient.post(
      `/meetings/${encodeURIComponent(meetingId)}/waiting/${encodeURIComponent(
        participantId
      )}/reject`,
      {}
    );
    return response.data;
  },

  async muteParticipant(meetingId, participantId) {
    const response = await apiClient.post(
      `/meetings/${encodeURIComponent(meetingId)}/participants/${encodeURIComponent(
        participantId
      )}/mute`,
      {}
    );
    return response.data;
  },

  async muteAllParticipants(meetingId) {
    const response = await apiClient.post(
      `/meetings/${encodeURIComponent(meetingId)}/participants/mute-all`,
      {}
    );
    return response.data;
  },

  async removeParticipant(meetingId, participantId) {
    const response = await apiClient.post(
      `/meetings/${encodeURIComponent(meetingId)}/participants/${encodeURIComponent(
        participantId
      )}/remove`,
      {}
    );
    return response.data;
  },
};
