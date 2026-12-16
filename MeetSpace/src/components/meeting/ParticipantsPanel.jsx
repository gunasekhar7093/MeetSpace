import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  UserX,
  Pin,
  ShieldCheck,
  Hand,
  Search,
  Check,
  X,
  Clock,
} from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '../common/Avatar';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import './meeting.css';

export function ParticipantsPanel({
  participants,
  waitingParticipants = [],
  isCurrentUserHost,
  pinnedId,
  mutingAll = false,
  mutingUserId = null,
  removingUserId = null,
  waitingActionUserId = null,
  onTogglePin,
  onMuteParticipant,
  onMuteAll,
  onRemoveParticipant,
  onApproveWaiting,
  onRejectWaiting,
}) {
  const [query, setQuery] = useState('');

  const filtered = participants.filter((p) =>
    p.name.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className="ms-sidebar-body">
      <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-color)', display: 'grid', gap: 10 }}>
        <div style={{ position: 'relative' }}>
          <Search
            size={15}
            style={{
              position: 'absolute',
              left: 10,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
            }}
          />
          <input
            id="participantSearch"
            name="participantSearch"
            type="text"
            placeholder="Search participants..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="ms-input ms-input--with-left"
            style={{ paddingTop: 7, paddingBottom: 7, fontSize: 13 }}
          />
        </div>

        {isCurrentUserHost && (
          <Button
            variant="secondary"
            size="sm"
            fullWidth
            loading={mutingAll}
            disabled={mutingAll}
            onClick={onMuteAll}
          >
            <MicOff size={14} />
            <span>Mute All Participants</span>
          </Button>
        )}
      </div>

      <div className="ms-participants-scroll">
        {isCurrentUserHost && waitingParticipants.length > 0 && (
          <div className="ms-waiting-section">
            <div className="ms-waiting-section__header">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Clock size={13} color="#d97706" /> Waiting Room
              </span>
              <Badge variant="warning">{waitingParticipants.length}</Badge>
            </div>
            {waitingParticipants.map((wp) => {
              const busy = waitingActionUserId === wp.id;
              return (
                <div key={wp.id} className="ms-participant-row">
                  <div className="ms-participant-info">
                    <Avatar name={wp.name} size="sm" />
                    <div style={{ minWidth: 0 }}>
                      <div className="ms-participant-name">{wp.name}</div>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        Waiting to join
                      </span>
                    </div>
                  </div>
                  <div className="ms-participant-actions">
                    <button
                      type="button"
                      className="ms-mini-icon-btn ms-mini-icon-btn--approve"
                      disabled={busy}
                      onClick={() => onApproveWaiting?.(wp.id)}
                      title={`Admit ${wp.name}`}
                      aria-label={`Admit ${wp.name}`}
                    >
                      <Check size={14} />
                    </button>
                    <button
                      type="button"
                      className="ms-mini-icon-btn ms-mini-icon-btn--danger"
                      disabled={busy}
                      onClick={() => onRejectWaiting?.(wp.id)}
                      title={`Decline ${wp.name}`}
                      aria-label={`Decline ${wp.name}`}
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {filtered.map((p) => (
          <div key={p.id} className="ms-participant-row">
            <div className="ms-participant-info">
              <Avatar name={p.name} color={p.avatarColor} size="sm" />
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="ms-participant-name">
                    {p.name} {p.isSelf ? '(You)' : ''}
                  </span>
                  {p.isHost && (
                    <Badge variant="primary">
                      <ShieldCheck size={11} /> Host
                    </Badge>
                  )}
                </div>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  {p.isHandRaised
                    ? 'Hand raised'
                    : p.isSpeaking && !p.isMuted
                    ? 'Speaking'
                    : p.isMuted
                    ? 'Muted'
                    : 'Active'}
                </span>
              </div>
            </div>

            <div className="ms-participant-actions">
              {p.isHandRaised && (
                <span title="Hand raised" style={{ color: '#d97706', display: 'flex', marginRight: 2 }}>
                  <Hand size={14} />
                </span>
              )}

              <span
                title={p.isCameraOn ? 'Camera On' : 'Camera Off'}
                style={{ color: p.isCameraOn ? 'var(--color-secondary)' : 'var(--text-muted)', display: 'flex' }}
              >
                {p.isCameraOn ? <Video size={14} /> : <VideoOff size={14} />}
              </span>

              {isCurrentUserHost && !p.isSelf ? (
                <button
                  type="button"
                  className="ms-mini-icon-btn"
                  disabled={p.isMuted || mutingUserId === p.id}
                  onClick={() => onMuteParticipant?.(p.id)}
                  title={p.isMuted ? 'Participant is muted' : `Mute ${p.name}`}
                  aria-label={p.isMuted ? `${p.name} is muted` : `Mute ${p.name}`}
                  style={p.isMuted ? { opacity: 0.75, cursor: 'default' } : undefined}
                >
                  {p.isMuted ? <MicOff size={14} color="#d93025" /> : <Mic size={14} />}
                </button>
              ) : (
                <span
                  title={p.isMuted ? 'Muted' : 'Mic On'}
                  style={{ color: p.isMuted ? 'var(--color-danger)' : 'var(--color-secondary)', display: 'flex', padding: '0 4px' }}
                >
                  {p.isMuted ? <MicOff size={14} /> : <Mic size={14} />}
                </span>
              )}

              <button
                type="button"
                className="ms-mini-icon-btn"
                onClick={() => onTogglePin(p.id)}
                title={pinnedId === p.id ? 'Unpin' : 'Pin video'}
                style={
                  pinnedId === p.id
                    ? { background: 'var(--color-primary-light)', color: 'var(--color-primary)' }
                    : undefined
                }
              >
                <Pin size={14} />
              </button>

              {isCurrentUserHost && !p.isSelf && (
                <button
                  type="button"
                  className="ms-mini-icon-btn ms-mini-icon-btn--danger"
                  disabled={removingUserId === p.id}
                  onClick={() => onRemoveParticipant?.(p)}
                  title={`Remove ${p.name}`}
                  aria-label={`Remove ${p.name}`}
                >
                  <UserX size={14} />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

