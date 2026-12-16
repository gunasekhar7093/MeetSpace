const ROOM_SESSION_PREFIX = 'meetspace:active-room:';

function getStorageKey(meetingId) {
  return `${ROOM_SESSION_PREFIX}${String(meetingId || '').trim().toLowerCase()}`;
}

export function getActiveRoomSession(meetingId) {
  if (!meetingId || typeof window === 'undefined' || !window.sessionStorage) {
    return null;
  }
  const normalizedId = String(meetingId).trim().toLowerCase();
  if (!normalizedId) return null;

  const key = getStorageKey(normalizedId);
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      parsed.meetingId !== normalizedId
    ) {
      window.sessionStorage.removeItem(key);
      return null;
    }

    return {
      meetingId: normalizedId,
      initialMicOn:
        typeof parsed.initialMicOn === 'boolean' ? parsed.initialMicOn : true,
      initialCameraOn:
        typeof parsed.initialCameraOn === 'boolean'
          ? parsed.initialCameraOn
          : true,
      selectedMicId:
        typeof parsed.selectedMicId === 'string' && parsed.selectedMicId
          ? parsed.selectedMicId
          : undefined,
      selectedCameraId:
        typeof parsed.selectedCameraId === 'string' && parsed.selectedCameraId
          ? parsed.selectedCameraId
          : undefined,
      displayName:
        typeof parsed.displayName === 'string' && parsed.displayName
          ? parsed.displayName
          : undefined,
    };
  } catch {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore storage cleanup errors
    }
    return null;
  }
}

export function hasActiveRoomSession(meetingId) {
  return Boolean(getActiveRoomSession(meetingId));
}

export function saveActiveRoomSession(meetingId, sessionData = {}) {
  if (!meetingId || typeof window === 'undefined' || !window.sessionStorage) {
    return;
  }
  try {
    window.sessionStorage.setItem(
      getStorageKey(meetingId),
      JSON.stringify({
        meetingId: String(meetingId).trim().toLowerCase(),
        initialMicOn: sessionData.initialMicOn ?? true,
        initialCameraOn: sessionData.initialCameraOn ?? true,
        selectedMicId: sessionData.selectedMicId || undefined,
        selectedCameraId: sessionData.selectedCameraId || undefined,
        displayName: sessionData.displayName || undefined,
      })
    );
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

export function clearActiveRoomSession(meetingId) {
  if (!meetingId || typeof window === 'undefined' || !window.sessionStorage) {
    return;
  }
  try {
    window.sessionStorage.removeItem(getStorageKey(meetingId));
  } catch {
    // Ignore storage errors
  }
}
