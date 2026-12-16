import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { TrackSource, TrackType } from 'livekit-server-sdk';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-only-access-secret-key-meetspace-hostcontrols';
process.env.JWT_REFRESH_SECRET = 'test-only-refresh-secret-key-meetspace-hostcontrols';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_REFRESH_EXPIRES_IN = '7d';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.LIVEKIT_URL = 'ws://127.0.0.1:7880';
process.env.LIVEKIT_API_KEY = 'test_livekit_key';
process.env.LIVEKIT_API_SECRET = 'test_livekit_secret_at_least_32_characters_long_for_security';

import { connectDB, disconnectDB } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { closeSocket, initSocket } from '../src/socket/socket.js';
import { presenceManager } from '../src/socket/socket.utils.js';
import {
  resetRoomServiceClientFactory,
  setRoomServiceClientFactory,
} from '../src/services/livekit.service.js';
import User from '../src/models/User.model.js';
import Meeting from '../src/models/Meeting.model.js';
import { signAccessToken } from '../src/utils/token.utils.js';
import { generateMeetingId } from '../src/utils/meetingId.utils.js';

const MONGOD_BIN = 'C:\\Program Files\\MongoDB\\Server\\8.3\\bin\\mongod.exe';
const TEST_DB_PORT = 27025;
const TEST_DB_DIR = path.resolve(
  'C:\\Users\\Guna sekhar\\.gemini\\antigravity\\brain\\83ff393e-9c3d-40bb-8f10-dd87e449b826\\scratch\\mongo-test-db-hostcontrols'
);

let mongodProcess = null;
let app = null;
let httpServer = null;
let socketUrl = null;

let hostUser = null;
let hostToken = null;
let guestUser1 = null;
let guestToken1 = null;
let guestUser2 = null;
let guestToken2 = null;
let outsiderUser = null;
let outsiderToken = null;

let activeSockets = [];
let mockLiveKitState = null;

function createMockRoomServiceClient() {
  return {
    async listParticipants(room) {
      return mockLiveKitState.participantsByRoom.get(room) || [];
    },
    async mutePublishedTrack(room, identity, trackSid, muted) {
      if (mockLiveKitState.muteError) {
        throw mockLiveKitState.muteError;
      }
      mockLiveKitState.muteCalls.push({ room, identity, trackSid, muted });
      const list = mockLiveKitState.participantsByRoom.get(room) || [];
      for (const p of list) {
        if (String(p.identity) === String(identity)) {
          for (const t of p.tracks || []) {
            if (t.sid === trackSid) {
              t.muted = muted;
            }
          }
        }
      }
      return { sid: trackSid, muted };
    },
    async removeParticipant(room, identity) {
      if (mockLiveKitState.removeError) {
        throw mockLiveKitState.removeError;
      }
      mockLiveKitState.removeCalls.push({ room, identity });
      const list = mockLiveKitState.participantsByRoom.get(room) || [];
      mockLiveKitState.participantsByRoom.set(
        room,
        list.filter((p) => String(p.identity) !== String(identity))
      );
    },
  };
}

function waitForPort(port, host = '127.0.0.1', timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = new net.Socket();
      socket.setTimeout(500);
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - start >= timeoutMs) {
          reject(new Error(`Timed out waiting for mongod on port ${port}`));
        } else {
          setTimeout(attempt, 200);
        }
      });
      socket.once('timeout', () => {
        socket.destroy();
        setTimeout(attempt, 200);
      });
      socket.connect(port, host);
    };
    attempt();
  });
}

function createClient(token) {
  const client = ioClient(socketUrl, {
    auth: { token },
    transports: ['websocket'],
    autoConnect: true,
    forceNew: true,
    reconnection: false,
  });
  activeSockets.push(client);
  return client;
}

function waitForConnect(socket, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    if (socket.connected) return resolve(socket);
    const timer = setTimeout(() => reject(new Error('Socket connect timed out')), timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent(socket, event, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for "${event}"`)), timeoutMs);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function emitWithAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, resolve);
  });
}

describe('MeetSpace Host Controls & Moderation Tests', () => {
  before(async () => {
    fs.rmSync(TEST_DB_DIR, { recursive: true, force: true });
    fs.mkdirSync(TEST_DB_DIR, { recursive: true });

    mongodProcess = spawn(
      MONGOD_BIN,
      ['--dbpath', TEST_DB_DIR, '--port', String(TEST_DB_PORT), '--bind_ip', '127.0.0.1', '--quiet'],
      { stdio: 'ignore', windowsHide: true }
    );

    await waitForPort(TEST_DB_PORT);
    process.env.MONGODB_URI = `mongodb://127.0.0.1:${TEST_DB_PORT}/meetspace_test_hostcontrols`;
    await connectDB(process.env.MONGODB_URI);

    await User.deleteMany({});
    await Meeting.deleteMany({});

    app = createApp();
    httpServer = http.createServer(app);
    initSocket(httpServer);

    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        socketUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    hostUser = await User.create({
      name: 'Alice Host',
      email: 'alice.host@meetspace.test',
      password: 'Password123!',
      role: 'user',
    });
    hostToken = signAccessToken(hostUser);

    guestUser1 = await User.create({
      name: 'Bob Guest',
      email: 'bob.guest@meetspace.test',
      password: 'Password123!',
      role: 'user',
    });
    guestToken1 = signAccessToken(guestUser1);

    guestUser2 = await User.create({
      name: 'Charlie Guest',
      email: 'charlie.guest@meetspace.test',
      password: 'Password123!',
      role: 'user',
    });
    guestToken2 = signAccessToken(guestUser2);

    outsiderUser = await User.create({
      name: 'Eve Outsider',
      email: 'eve.outsider@meetspace.test',
      password: 'Password123!',
      role: 'user',
    });
    outsiderToken = signAccessToken(outsiderUser);
  });

  beforeEach(() => {
    mockLiveKitState = {
      participantsByRoom: new Map(),
      muteCalls: [],
      removeCalls: [],
      muteError: null,
      removeError: null,
    };
    setRoomServiceClientFactory(() => createMockRoomServiceClient());
  });

  afterEach(async () => {
    resetRoomServiceClientFactory();
    for (const s of activeSockets) {
      if (s.connected) s.disconnect();
    }
    activeSockets = [];
    presenceManager.rooms.clear();
    presenceManager.screenSharers.clear();
    await Meeting.deleteMany({});
  });

  after(async () => {
    closeSocket();
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await disconnectDB();
    if (mongodProcess && !mongodProcess.killed) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 3000);
        mongodProcess.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        mongodProcess.kill();
      });
    }
    fs.rmSync(TEST_DB_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  // ── 1. Lock / Unlock Room ──────────────────────────────────────────────────
  it('allows host to lock/unlock room, rejects non-host, blocks new joins, preserves joined participants', async () => {
    const meeting = await Meeting.create({
      title: 'Lockable Room',
      meetingId: generateMeetingId(),
      host: hostUser._id,
      status: 'active',
      isInstant: true,
      participants: [
        { user: hostUser._id, status: 'joined', joinedAt: new Date() },
        { user: guestUser1._id, status: 'joined', joinedAt: new Date() },
      ],
    });

    const hostSock = await waitForConnect(createClient(hostToken));
    const bobSock = await waitForConnect(createClient(guestToken1));
    await emitWithAck(hostSock, 'meeting:join', { meetingId: meeting.meetingId });
    await emitWithAck(bobSock, 'meeting:join', { meetingId: meeting.meetingId });

    // Non-host cannot lock
    const nonHostLock = await request(app)
      .patch(`/api/meetings/${meeting.meetingId}`)
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({ settings: { isLocked: true } });
    assert.equal(nonHostLock.status, 403);

    // Host locks room & existing participants receive broadcast
    const settingsBroadcast = waitForEvent(bobSock, 'meeting:settings-updated');
    const lockRes = await request(app)
      .patch(`/api/meetings/${meeting.meetingId}`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ settings: { isLocked: true } });
    assert.equal(lockRes.status, 200);
    assert.equal(lockRes.body.data.meeting.settings.isLocked, true);

    const broadcasted = await settingsBroadcast;
    assert.equal(broadcasted.settings.isLocked, true);

    // New user (Charlie) is blocked from joining locked room
    const charlieJoin = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/join`)
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({});
    assert.equal(charlieJoin.status, 403);
    assert.match(charlieJoin.body.message, /locked/i);

    // Blocked user cannot fetch LiveKit token either
    const charlieTokenRes = await request(app)
      .post('/api/livekit/token')
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({ meetingId: meeting.meetingId });
    assert.equal(charlieTokenRes.status, 403);

    // Already-joined Bob remains connected and can still fetch token / stay in room
    const bobTokenRes = await request(app)
      .post('/api/livekit/token')
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({ meetingId: meeting.meetingId });
    assert.equal(bobTokenRes.status, 200);

    // Host unlocks room -> Charlie can now join
    const unlockRes = await request(app)
      .patch(`/api/meetings/${meeting.meetingId}`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ settings: { isLocked: false } });
    assert.equal(unlockRes.status, 200);
    assert.equal(unlockRes.body.data.meeting.settings.isLocked, false);

    const charlieJoinAfter = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/join`)
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({});
    assert.equal(charlieJoinAfter.status, 200);
    assert.equal(charlieJoinAfter.body.data.participant.status, 'joined');
  });

  // ── 2. Waiting Room (Pending, Security Block, Approval, Rejection, Multi-tab, Disable) ──
  it('enforces waiting room isolation until host approval, notifies host, and supports multi-tab approval', async () => {
    const meeting = await Meeting.create({
      title: 'Waiting Room Sync',
      meetingId: generateMeetingId(),
      host: hostUser._id,
      status: 'active',
      isInstant: true,
      participants: [{ user: hostUser._id, status: 'joined', joinedAt: new Date() }],
      settings: { waitingRoomEnabled: true },
    });

    const hostSock = await waitForConnect(createClient(hostToken));
    await emitWithAck(hostSock, 'meeting:join', { meetingId: meeting.meetingId });

    // Bob attempts to join -> placed in 'waiting'
    const hostNotifiedPromise = waitForEvent(hostSock, 'waiting-room:updated');
    const bobJoin = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/join`)
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({});
    assert.equal(bobJoin.status, 200);
    assert.equal(bobJoin.body.data.participant.status, 'waiting');

    const waitNotify = await hostNotifiedPromise;
    assert.equal(waitNotify.waitingParticipants.length, 1);
    assert.equal(waitNotify.waitingParticipants[0].id, String(guestUser1._id));

    // Bob MUST NOT get a LiveKit token or join active Socket room before approval
    const waitingTokenAttempt = await request(app)
      .post('/api/livekit/token')
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({ meetingId: meeting.meetingId });
    assert.equal(waitingTokenAttempt.status, 403);
    assert.match(waitingTokenAttempt.body.message, /waiting room/i);

    const bobTab1 = await waitForConnect(createClient(guestToken1));
    const bobTab2 = await waitForConnect(createClient(guestToken1));

    const blockedJoinAck = await emitWithAck(bobTab1, 'meeting:join', {
      meetingId: meeting.meetingId,
    });
    assert.equal(blockedJoinAck.success, false);
    assert.match(blockedJoinAck.message, /waiting for host approval/i);

    // Bob tabs enter waiting room
    const wAck1 = await emitWithAck(bobTab1, 'waiting-room:enter', { meetingId: meeting.meetingId });
    const wAck2 = await emitWithAck(bobTab2, 'waiting-room:enter', { meetingId: meeting.meetingId });
    assert.equal(wAck1.success, true);
    assert.equal(wAck2.success, true);

    // Non-host (Charlie/Outsider or Bob self-approving) cannot approve via HTTP or Socket
    const unauthorizedApprove = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/waiting/${guestUser1._id}/approve`)
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({});
    assert.equal(unauthorizedApprove.status, 403);

    const forgedSocketApprove = await emitWithAck(bobTab1, 'waiting-room:approve', {
      meetingId: meeting.meetingId,
      participantId: String(guestUser1._id),
    });
    assert.equal(forgedSocketApprove.success, false);

    // Host approves Bob -> BOTH waiting tabs receive waiting-room:approved
    const approvedTab1 = waitForEvent(bobTab1, 'waiting-room:approved');
    const approvedTab2 = waitForEvent(bobTab2, 'waiting-room:approved');
    const approveRes = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/waiting/${guestUser1._id}/approve`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({});
    assert.equal(approveRes.status, 200);

    await approvedTab1;
    await approvedTab2;

    // Now Bob can get LiveKit token and join Socket.IO room
    const approvedToken = await request(app)
      .post('/api/livekit/token')
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({ meetingId: meeting.meetingId });
    assert.equal(approvedToken.status, 200);

    const joinedAck = await emitWithAck(bobTab1, 'meeting:join', {
      meetingId: meeting.meetingId,
    });
    assert.equal(joinedAck.success, true);
  });

  it('rejects declined waiting participant permanently from re-entering and admits queued guests when waiting room is disabled', async () => {
    const meeting = await Meeting.create({
      title: 'Waiting Decline & Disable',
      meetingId: generateMeetingId(),
      host: hostUser._id,
      status: 'active',
      isInstant: true,
      participants: [{ user: hostUser._id, status: 'joined', joinedAt: new Date() }],
      settings: { waitingRoomEnabled: true },
    });

    // Charlie enters waiting room
    await request(app)
      .post(`/api/meetings/${meeting.meetingId}/join`)
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({});
    const charlieSock = await waitForConnect(createClient(guestToken2));
    await emitWithAck(charlieSock, 'waiting-room:enter', { meetingId: meeting.meetingId });

    // Non-host cannot reject
    const badReject = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/waiting/${guestUser2._id}/reject`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({});
    assert.equal(badReject.status, 403);

    // Host rejects Charlie
    const rejectedEvent = waitForEvent(charlieSock, 'waiting-room:rejected');
    const rejectRes = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/waiting/${guestUser2._id}/reject`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({});
    assert.equal(rejectRes.status, 200);
    await rejectedEvent;

    // Rejected Charlie cannot rejoin or get token
    const retryJoin = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/join`)
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({});
    assert.equal(retryJoin.status, 403);

    const retryToken = await request(app)
      .post('/api/livekit/token')
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({ meetingId: meeting.meetingId });
    assert.equal(retryToken.status, 403);

    // Bob waits in waiting room, then Host disables Waiting Room -> Bob auto-admitted
    await request(app)
      .post(`/api/meetings/${meeting.meetingId}/join`)
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({});
    const bobSock = await waitForConnect(createClient(guestToken1));
    await emitWithAck(bobSock, 'waiting-room:enter', { meetingId: meeting.meetingId });

    const bobApprovedPromise = waitForEvent(bobSock, 'waiting-room:approved');
    const disableRes = await request(app)
      .patch(`/api/meetings/${meeting.meetingId}`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ settings: { waitingRoomEnabled: false } });
    assert.equal(disableRes.status, 200);
    await bobApprovedPromise;

    const bobToken = await request(app)
      .post('/api/livekit/token')
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({ meetingId: meeting.meetingId });
    assert.equal(bobToken.status, 200);
  });

  // ── 3. Mute Individual Participant & Mute All ──────────────────────────────
  it('mutes individual participant and Mute All via LiveKit RoomServiceClient, excluding host, rejecting non-host', async () => {
    const meeting = await Meeting.create({
      title: 'Audio Moderation Room',
      meetingId: generateMeetingId(),
      host: hostUser._id,
      status: 'active',
      isInstant: true,
      participants: [
        { user: hostUser._id, status: 'joined', joinedAt: new Date() },
        { user: guestUser1._id, status: 'joined', joinedAt: new Date() },
        { user: guestUser2._id, status: 'joined', joinedAt: new Date() },
      ],
    });

    mockLiveKitState.participantsByRoom.set(meeting.meetingId, [
      {
        identity: String(hostUser._id),
        tracks: [{ sid: 'TR_HOST_MIC', type: TrackType.AUDIO, source: TrackSource.MICROPHONE, muted: false }],
      },
      {
        identity: String(guestUser1._id),
        tracks: [{ sid: 'TR_BOB_MIC', type: TrackType.AUDIO, source: TrackSource.MICROPHONE, muted: false }],
      },
      {
        identity: String(guestUser2._id),
        tracks: [{ sid: 'TR_CHARLIE_MIC', type: TrackType.AUDIO, source: TrackSource.MICROPHONE, muted: false }],
      },
    ]);

    const hostSock = await waitForConnect(createClient(hostToken));
    const bobSock = await waitForConnect(createClient(guestToken1));
    const charlieSock = await waitForConnect(createClient(guestToken2));
    await emitWithAck(hostSock, 'meeting:join', {
      meetingId: meeting.meetingId,
      mediaState: { isMuted: false, isCameraOn: true },
    });
    await emitWithAck(bobSock, 'meeting:join', {
      meetingId: meeting.meetingId,
      mediaState: { isMuted: false, isCameraOn: true },
    });
    await emitWithAck(charlieSock, 'meeting:join', {
      meetingId: meeting.meetingId,
      mediaState: { isMuted: false, isCameraOn: true },
    });

    // Non-host cannot mute Bob or Mute All
    const badMute = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/participants/${guestUser1._id}/mute`)
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({});
    assert.equal(badMute.status, 403);

    const badMuteAll = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/participants/mute-all`)
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({});
    assert.equal(badMuteAll.status, 403);

    // Host mutes Bob individually -> LiveKit mutePublishedTrack called + Socket events emitted
    const bobHostMutedPromise = waitForEvent(bobSock, 'host:muted');
    const roomMediaUpdatePromise = waitForEvent(charlieSock, 'participant:media-state');
    const muteBobRes = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/participants/${guestUser1._id}/mute`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({});
    assert.equal(muteBobRes.status, 200);
    assert.equal(muteBobRes.body.data.trackMutedCount, 1);

    await bobHostMutedPromise;
    const roomMediaUpdate = await roomMediaUpdatePromise;
    assert.equal(roomMediaUpdate.userId, String(guestUser1._id));
    assert.equal(roomMediaUpdate.isMuted, true);

    // Verify only Bob's track was muted in mock LiveKit
    assert.equal(mockLiveKitState.muteCalls.length, 1);
    assert.deepEqual(mockLiveKitState.muteCalls[0], {
      room: meeting.meetingId,
      identity: String(guestUser1._id),
      trackSid: 'TR_BOB_MIC',
      muted: true,
    });

    // If LiveKit fails, backend refuses to fake muted status
    mockLiveKitState.muteError = new Error('LiveKit unavailable');
    const failedMute = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/participants/${guestUser2._id}/mute`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({});
    assert.equal(failedMute.status, 502);
    mockLiveKitState.muteError = null;

    // Host executes Mute All -> mutes Charlie's track, EXCLUDES Host
    let hostReceivedMutedEvent = false;
    hostSock.once('host:muted', () => {
      hostReceivedMutedEvent = true;
    });
    const charlieHostMutedPromise = waitForEvent(charlieSock, 'host:muted');

    const muteAllRes = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/participants/mute-all`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({});
    assert.equal(muteAllRes.status, 200);
    assert.ok(!muteAllRes.body.data.mutedUserIds.includes(String(hostUser._id)));
    assert.ok(muteAllRes.body.data.mutedUserIds.includes(String(guestUser2._id)));

    await charlieHostMutedPromise;
    assert.equal(hostReceivedMutedEvent, false);
    const hostTrack = mockLiveKitState.participantsByRoom
      .get(meeting.meetingId)
      .find((p) => p.identity === String(hostUser._id)).tracks[0];
    assert.equal(hostTrack.muted, false);
  });

  // ── 4. Remove Participant (LiveKit disconnect, Multi-tab Socket removal, Re-entry blocked) ──
  it('removes participant via LiveKit & all Socket.IO tabs, rejects non-host and self-removal, blocks rejoin', async () => {
    const meeting = await Meeting.create({
      title: 'Removal Policy Room',
      meetingId: generateMeetingId(),
      host: hostUser._id,
      status: 'active',
      isInstant: true,
      participants: [
        { user: hostUser._id, status: 'joined', joinedAt: new Date() },
        { user: guestUser1._id, status: 'joined', joinedAt: new Date() },
        { user: guestUser2._id, status: 'joined', joinedAt: new Date() },
      ],
    });

    mockLiveKitState.participantsByRoom.set(meeting.meetingId, [
      { identity: String(hostUser._id), tracks: [] },
      { identity: String(guestUser1._id), tracks: [] },
      { identity: String(guestUser2._id), tracks: [] },
    ]);

    const hostSock = await waitForConnect(createClient(hostToken));
    const bobTab1 = await waitForConnect(createClient(guestToken1));
    const bobTab2 = await waitForConnect(createClient(guestToken1));
    const charlieSock = await waitForConnect(createClient(guestToken2));

    await emitWithAck(hostSock, 'meeting:join', { meetingId: meeting.meetingId });
    await emitWithAck(bobTab1, 'meeting:join', { meetingId: meeting.meetingId });
    await emitWithAck(bobTab2, 'meeting:join', { meetingId: meeting.meetingId });
    await emitWithAck(charlieSock, 'meeting:join', { meetingId: meeting.meetingId });

    // Non-host cannot remove
    const badRemove = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/participants/${guestUser1._id}/remove`)
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({});
    assert.equal(badRemove.status, 403);

    // Host cannot remove themselves
    const selfRemove = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/participants/${hostUser._id}/remove`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({});
    assert.equal(selfRemove.status, 400);

    // Host removes Bob -> disconnects LiveKit, disconnects both Socket tabs, broadcasts participant:left to Charlie
    const bobRemoved1 = waitForEvent(bobTab1, 'participant:removed');
    const bobRemoved2 = waitForEvent(bobTab2, 'participant:removed');
    const charlieLeft = waitForEvent(charlieSock, 'participant:left');

    const removeRes = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/participants/${guestUser1._id}/remove`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({});
    assert.equal(removeRes.status, 200);
    assert.equal(mockLiveKitState.removeCalls.length, 1);
    assert.equal(mockLiveKitState.removeCalls[0].identity, String(guestUser1._id));

    await bobRemoved1;
    await bobRemoved2;
    const leftPayload = await charlieLeft;
    assert.equal(leftPayload.userId, String(guestUser1._id));
    assert.equal(leftPayload.removedByHost, true);
    assert.equal(presenceManager.getUserSockets(meeting.meetingId, guestUser1._id).length, 0);

    // Bob cannot rejoin, get details, get LiveKit token, or reconnect Socket.IO
    const rejoinRes = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/join`)
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({});
    assert.equal(rejoinRes.status, 403);

    const tokenRes = await request(app)
      .post('/api/livekit/token')
      .set('Authorization', `Bearer ${guestToken1}`)
      .send({ meetingId: meeting.meetingId });
    assert.equal(tokenRes.status, 403);

    const detailsRes = await request(app)
      .get(`/api/meetings/${meeting.meetingId}`)
      .set('Authorization', `Bearer ${guestToken1}`);
    assert.equal(detailsRes.status, 403);

    const bobReconnectSock = await waitForConnect(createClient(guestToken1));
    const socketRejoinAck = await emitWithAck(bobReconnectSock, 'meeting:join', {
      meetingId: meeting.meetingId,
    });
    assert.equal(socketRejoinAck.success, false);
    assert.match(socketRejoinAck.message, /removed/i);
  });

  // ── 5. Host Reconnect Syncs Waiting Room & No-Track Mute & Waiting Leave ──
  it('syncs pending waiting room to host on reconnect, updates host on guest waiting leave, and handles participant without audio track', async () => {
    const meeting = await Meeting.create({
      title: 'Waiting Sync & No-Audio Track',
      meetingId: generateMeetingId(),
      host: hostUser._id,
      status: 'active',
      isInstant: true,
      participants: [
        { user: hostUser._id, status: 'joined', joinedAt: new Date() },
        { user: guestUser1._id, status: 'joined', joinedAt: new Date() },
      ],
      settings: { waitingRoomEnabled: true },
    });

    // Charlie enters waiting room while Host is temporarily disconnected
    const charlieJoin = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/join`)
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({});
    assert.equal(charlieJoin.status, 200);
    assert.equal(charlieJoin.body.data.participant.status, 'waiting');

    // Host connects/reconnects -> receives waiting-room:updated immediately on meeting:join
    const hostSock = await waitForConnect(createClient(hostToken));
    const initialWaitingSync = waitForEvent(hostSock, 'waiting-room:updated');
    await emitWithAck(hostSock, 'meeting:join', { meetingId: meeting.meetingId });
    const syncedPayload = await initialWaitingSync;
    assert.equal(syncedPayload.waitingParticipants.length, 1);
    assert.equal(syncedPayload.waitingParticipants[0].id, String(guestUser2._id));

    // Host queries GET /waiting -> returns Charlie; non-host gets 403
    const nonHostWaiting = await request(app)
      .get(`/api/meetings/${meeting.meetingId}/waiting`)
      .set('Authorization', `Bearer ${guestToken1}`);
    assert.equal(nonHostWaiting.status, 403);

    const hostWaiting = await request(app)
      .get(`/api/meetings/${meeting.meetingId}/waiting`)
      .set('Authorization', `Bearer ${hostToken}`);
    assert.equal(hostWaiting.status, 200);
    assert.equal(hostWaiting.body.data.waitingParticipants.length, 1);

    // Charlie leaves waiting room -> host's waiting list empties
    const emptiedPromise = waitForEvent(hostSock, 'waiting-room:updated');
    const leaveWaitingRes = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/leave`)
      .set('Authorization', `Bearer ${guestToken2}`)
      .send({});
    assert.equal(leaveWaitingRes.status, 200);
    const emptiedPayload = await emptiedPromise;
    assert.equal(emptiedPayload.waitingParticipants.length, 0);

    // Muting Bob when Bob has no published LiveKit audio track succeeds gracefully
    mockLiveKitState.participantsByRoom.set(meeting.meetingId, [
      { identity: String(guestUser1._id), tracks: [] },
    ]);
    const muteNoTrackRes = await request(app)
      .post(`/api/meetings/${meeting.meetingId}/participants/${guestUser1._id}/mute`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({});
    assert.equal(muteNoTrackRes.status, 200);
    assert.equal(muteNoTrackRes.body.data.hadAudioTrack, false);
    assert.equal(muteNoTrackRes.body.data.trackMutedCount, 0);
  });
});
