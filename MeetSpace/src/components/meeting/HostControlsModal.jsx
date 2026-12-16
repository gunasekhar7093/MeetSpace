import { Shield, Lock, Unlock, MicOff, Power, Check, X, Clock } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Avatar } from '../common/Avatar';
import { Badge } from '../common/Badge';

export function HostControlsModal({
  isOpen,
  onClose,
  roomSettings,
  updatingSettingKey,
  mutingAll,
  waitingParticipants = [],
  waitingActionUserId,
  onUpdateRoomSetting,
  onMuteAll,
  onApproveWaiting,
  onRejectWaiting,
  onEndMeetingForAll,
}) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Host Controls & Moderation"
      footer={
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: 12,
            borderRadius: 'var(--radius-md)',
            background: 'var(--color-primary-light)',
            color: 'var(--color-primary)',
            fontSize: 13.5,
            fontWeight: 500,
          }}
        >
          <Shield size={18} />
          <span>You have host privileges for this MeetSpace session.</span>
        </div>

        <div>
          <div className="ms-toggle-row">
            <div>
              <h4>Lock Meeting Room</h4>
              <p>Prevent new participants from joining</p>
            </div>
            <input
              type="checkbox"
              aria-label="Lock Meeting Room"
              checked={roomSettings.isLocked}
              disabled={updatingSettingKey === 'isLocked'}
              onChange={(e) => onUpdateRoomSetting('isLocked', e.target.checked)}
            />
          </div>

          <div className="ms-toggle-row">
            <div>
              <h4>Waiting Room</h4>
              <p>Require host approval before guests enter</p>
            </div>
            <input
              type="checkbox"
              aria-label="Waiting Room"
              checked={roomSettings.waitingRoom}
              disabled={updatingSettingKey === 'waitingRoom'}
              onChange={(e) => onUpdateRoomSetting('waitingRoom', e.target.checked)}
            />
          </div>

          <div className="ms-toggle-row">
            <div>
              <h4>Allow Screen Sharing</h4>
              <p>Let non-host participants present their screen</p>
            </div>
            <input
              type="checkbox"
              aria-label="Allow Screen Sharing"
              checked={roomSettings.allowScreenShare}
              disabled={updatingSettingKey === 'allowScreenShare'}
              onChange={(e) => onUpdateRoomSetting('allowScreenShare', e.target.checked)}
            />
          </div>

          <div className="ms-toggle-row">
            <div>
              <h4>Allow In-Meeting Chat</h4>
              <p>Enable text messaging in the chat drawer</p>
            </div>
            <input
              type="checkbox"
              aria-label="Allow In-Meeting Chat"
              checked={roomSettings.allowChat}
              disabled={updatingSettingKey === 'allowChat'}
              onChange={(e) => onUpdateRoomSetting('allowChat', e.target.checked)}
            />
          </div>
        </div>

        {waitingParticipants.length > 0 && (
          <div style={{ paddingTop: 8, borderTop: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 13.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Clock size={14} color="#d97706" /> Waiting Room Requests
              </span>
              <Badge variant="warning">{waitingParticipants.length} pending</Badge>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 190, overflowY: 'auto' }}>
              {waitingParticipants.map((wp) => {
                const busy = waitingActionUserId === wp.id;
                return (
                  <div key={wp.id} className="ms-participant-row">
                    <div className="ms-participant-info">
                      <Avatar name={wp.name} size="sm" />
                      <div style={{ minWidth: 0 }}>
                        <div className="ms-participant-name">{wp.name}</div>
                        {wp.email && (
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {wp.email}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="ms-participant-actions">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={busy}
                        onClick={() => onApproveWaiting?.(wp.id)}
                        title={`Admit ${wp.name}`}
                      >
                        <Check size={14} /> Admit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => onRejectWaiting?.(wp.id)}
                        title={`Decline ${wp.name}`}
                      >
                        <X size={14} /> Decline
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid var(--border-color)' }}>
          <Button
            variant="secondary"
            loading={mutingAll}
            disabled={mutingAll}
            onClick={onMuteAll}
          >
            <MicOff size={15} />
            <span>Mute All Participants</span>
          </Button>
          <Button
            variant="outline"
            loading={updatingSettingKey === 'isLocked'}
            disabled={updatingSettingKey === 'isLocked'}
            onClick={() => onUpdateRoomSetting('isLocked', !roomSettings.isLocked)}
          >
            {roomSettings.isLocked ? <Unlock size={15} /> : <Lock size={15} />}
            <span>{roomSettings.isLocked ? 'Unlock Room' : 'Lock Room'}</span>
          </Button>
          <Button variant="danger" onClick={onEndMeetingForAll}>
            <Power size={15} />
            <span>End Meeting for All</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}

