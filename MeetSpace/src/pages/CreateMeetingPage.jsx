import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Video,
  Copy,
  Check,
  ArrowRight,
  Shield,
  AlertCircle,
} from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { Card } from '../components/common/Card';
import { Input } from '../components/common/Input';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { useAuth, useMeetings, useToast } from '../hooks/useAppContext';
import { validateRequired } from '../utils/validators';
import { copyTextToClipboard } from '../utils/meetingHelpers';
import { formatMeetingDate, formatMeetingTime } from '../utils/formatters';
import './pages.css';

function getDefaultScheduleDate() {
  const future = new Date(Date.now() + 60 * 60 * 1000);
  const year = future.getFullYear();
  const month = String(future.getMonth() + 1).padStart(2, '0');
  const day = String(future.getDate()).padStart(2, '0');
  const hours = String(future.getHours()).padStart(2, '0');
  const mins = String(future.getMinutes()).padStart(2, '0');
  return { date: `${year}-${month}-${day}`, time: `${hours}:${mins}` };
}

export function CreateMeetingPage() {
  const { user } = useAuth();
  const { createMeeting } = useMeetings();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const defaultSchedule = getDefaultScheduleDate();
  const [mode, setMode] = useState('instant'); // 'instant' | 'scheduled'
  const [form, setForm] = useState({
    title: '',
    description: '',
    date: defaultSchedule.date,
    time: defaultSchedule.time,
    participantLimit: 50,
    waitingRoomEnabled: false,
  });
  const [errors, setErrors] = useState({});
  const [apiError, setApiError] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createdMeeting, setCreatedMeeting] = useState(null);
  const [copiedField, setCopiedField] = useState('');

  useEffect(() => {
    document.documentElement.classList.add('ms-no-page-scroll');
    document.body.classList.add('ms-no-page-scroll');
    return () => {
      document.documentElement.classList.remove('ms-no-page-scroll');
      document.body.classList.remove('ms-no-page-scroll');
    };
  }, []);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
    setErrors((prev) => ({ ...prev, [name]: '' }));
    setApiError('');
  };

  const validate = () => {
    const nextErrors = {};
    if (mode === 'scheduled') {
      nextErrors.title = validateRequired(form.title, 'Meeting title');
      nextErrors.date = validateRequired(form.date, 'Meeting date');
      nextErrors.time = validateRequired(form.time, 'Start time');
    } else if (form.title.trim() && form.title.trim().length < 2) {
      nextErrors.title = 'Meeting title must be at least 2 characters.';
    }

    const rawLimit = String(form.participantLimit ?? '').trim();
    if (!rawLimit) {
      nextErrors.participantLimit = 'Participant limit is required.';
    } else {
      const parsedLimit = Number(rawLimit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 2 || parsedLimit > 500) {
        nextErrors.participantLimit =
          'Participant limit must be a whole number between 2 and 500.';
      }
    }

    setErrors(nextErrors);
    return !Object.values(nextErrors).some(Boolean);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setIsCreating(true);
    setApiError('');
    try {
      const isInstant = mode === 'instant';
      const scheduledAt = !isInstant
        ? new Date(`${form.date}T${form.time}:00`).toISOString()
        : undefined;

      const created = await createMeeting({
        title:
          form.title.trim() ||
          `${(user?.fullName || 'MeetSpace').split(' ')[0]}’s Instant Meeting`,
        description: form.description.trim(),
        isInstant,
        scheduledAt,
        settings: {
          waitingRoomEnabled: Boolean(form.waitingRoomEnabled),
          participantLimit: Number(form.participantLimit),
        },
      });

      setCreatedMeeting(created);
      showToast('Meeting created and saved to MeetSpace.', 'success');
    } catch (err) {
      if (Array.isArray(err.errors)) {
        const fieldErrors = {};
        for (const item of err.errors) {
          if (item.field === 'scheduledAt') fieldErrors.date = item.message;
          else if (item.field === 'settings.participantLimit') {
            fieldErrors.participantLimit = item.message;
          } else if (item.field) {
            fieldErrors[item.field] = item.message;
          }
        }
        setErrors((prev) => ({ ...prev, ...fieldErrors }));
      }
      setApiError(err.message || 'Failed to create meeting.');
      showToast(err.message || 'Failed to create meeting.', 'error');
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopy = async (text, field) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedField(field);
      showToast(`${field === 'id' ? 'Meeting ID' : 'Meeting link'} copied!`, 'success');
      setTimeout(() => setCopiedField(''), 2000);
    }
  };

  return (
    <DashboardLayout
      shellClassName="ms-app-shell--create"
      mainClassName="ms-main-content--create"
    >
      <div className="ms-create-shell">
        <div className="ms-page-header ms-create-header">
          <h1>Create New Meet</h1>
        </div>

        <div className="ms-two-col ms-create-grid">
          <Card padded={false} className="ms-create-form-card">
            <form
              onSubmit={handleCreate}
              className="ms-create-form"
              noValidate
            >
              <div className="ms-create-form__scroll">
                <div className="ms-mode-tabs ms-create-mode-tabs">
                  <button
                    type="button"
                    className={`ms-mode-tab ms-create-mode-tab ${
                      mode === 'instant' ? 'ms-mode-tab--active' : ''
                    }`}
                    onClick={() => {
                      setMode('instant');
                      setErrors({});
                      setApiError('');
                    }}
                  >
                    <strong>Instant Meeting</strong>
                  </button>

                  <button
                    type="button"
                    className={`ms-mode-tab ms-create-mode-tab ${
                      mode === 'scheduled' ? 'ms-mode-tab--active' : ''
                    }`}
                    onClick={() => {
                      setMode('scheduled');
                      setApiError('');
                    }}
                  >
                    <strong>Schedule for Later</strong>
                  </button>
                </div>

                {apiError && (
                  <div
                    role="alert"
                    style={{
                      padding: '10px 14px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--color-danger-light)',
                      color: 'var(--color-danger)',
                      fontSize: 13.5,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <AlertCircle size={16} />
                    <span>{apiError}</span>
                  </div>
                )}

                <div className="ms-create-row-pair">
                  <Input
                    label="Title"
                    name="title"
                    className="ms-create-input"
                    placeholder="optional"
                    value={form.title}
                    onChange={handleChange}
                    error={errors.title}
                  />

                  <Input
                    label="Participant Limit"
                    id="participantLimit"
                    name="participantLimit"
                    type="number"
                    min={2}
                    max={500}
                    step={1}
                    inputMode="numeric"
                    className="ms-create-input"
                    placeholder="e.g., 50"
                    value={form.participantLimit}
                    onChange={handleChange}
                    error={errors.participantLimit}
                  />
                </div>

                <div className="ms-field">
                  <label htmlFor="description" className="ms-field__label">
                    Description
                  </label>
                  <textarea
                    id="description"
                    name="description"
                    rows={3}
                    className="ms-textarea ms-create-textarea"
                    placeholder="optional"
                    value={form.description}
                    onChange={handleChange}
                  />
                </div>

                {mode === 'scheduled' && (
                  <div className="ms-form-grid">
                    <Input
                      label="Date"
                      name="date"
                      type="date"
                      className="ms-create-input"
                      value={form.date}
                      onChange={handleChange}
                      error={errors.date}
                    />
                    <Input
                      label="Start Time"
                      name="time"
                      type="time"
                      className="ms-create-input"
                      value={form.time}
                      onChange={handleChange}
                      error={errors.time}
                    />
                  </div>
                )}

                <div className="ms-create-approval-section">
                  <div className="ms-create-approval-row">
                    <div className="ms-toggle-row__text">
                      <label
                        id="waitingRoomLabel"
                        htmlFor="waitingRoomEnabled"
                        className="ms-toggle-row__title"
                      >
                        Approval
                      </label>
                      <p id="waitingRoomDesc" className="ms-create-approval-desc">
                        Host approval to join
                      </p>
                    </div>
                    <button
                      id="waitingRoomEnabled"
                      type="button"
                      role="switch"
                      aria-checked={form.waitingRoomEnabled}
                      aria-labelledby="waitingRoomLabel"
                      aria-describedby="waitingRoomDesc"
                      className={`ms-switch ${form.waitingRoomEnabled ? 'ms-switch--checked' : ''}`}
                      onClick={() => {
                        setForm((prev) => ({
                          ...prev,
                          waitingRoomEnabled: !prev.waitingRoomEnabled,
                        }));
                        setApiError('');
                      }}
                    >
                      <span className="ms-switch__thumb" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="ms-create-submit-row">
                  <Button
                    type="submit"
                    size="lg"
                    className="ms-create-submit-btn"
                    loading={isCreating}
                  >
                    {mode === 'instant' ? 'Start Now' : 'Create Meet'}
                  </Button>
                </div>
              </div>
            </form>
          </Card>

          <Card padded={false} className="ms-create-preview-card">
            {createdMeeting ? (
              <div className="ms-create-result">
                <div className="ms-create-result__header">
                  <Badge variant="success">
                    {createdMeeting.status === 'active' ? 'Live Room Created' : 'Meeting Scheduled'}
                  </Badge>
                  <h2 className="ms-create-result__title">{createdMeeting.title}</h2>
                  <p className="ms-create-result__subtitle">
                    {createdMeeting.isInstant
                      ? 'Instant session created and persisted in MongoDB.'
                      : `${formatMeetingDate(createdMeeting.scheduledAt)} at ${formatMeetingTime(
                          createdMeeting.scheduledAt
                        )}`}
                  </p>
                </div>

                <div className="ms-create-result__field">
                  <span className="ms-field__label">Meeting ID</span>
                  <div className="ms-copy-box ms-create-copy-box">
                    <code>{createdMeeting.meetingId}</code>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="ms-create-copy-btn"
                      onClick={() => handleCopy(createdMeeting.meetingId, 'id')}
                    >
                      {copiedField === 'id' ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedField === 'id' ? 'Copied' : 'Copy ID'}</span>
                    </Button>
                  </div>
                </div>

                <div className="ms-create-result__field">
                  <span className="ms-field__label">Shareable Meeting Link</span>
                  <div className="ms-copy-box ms-create-copy-box">
                    <code>{createdMeeting.meetingLink}</code>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="ms-create-copy-btn"
                      onClick={() => handleCopy(createdMeeting.meetingLink, 'link')}
                    >
                      {copiedField === 'link' ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedField === 'link' ? 'Copied' : 'Copy Link'}</span>
                    </Button>
                  </div>
                </div>

                <div className="ms-create-result__security">
                  <Shield size={16} aria-hidden="true" />
                  <span>
                    Generated securely by the MeetSpace backend with host ownership assigned to{' '}
                    {createdMeeting.host?.name || user?.fullName}.
                  </span>
                </div>

                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  onClick={() =>
                    navigate(`/room/${createdMeeting.meetingId}`, {
                      state: { preloadedMeeting: createdMeeting },
                    })
                  }
                >
                  <span>Enter Meeting Room</span>
                  <ArrowRight size={17} />
                </Button>
              </div>
            ) : (
              <div className="ms-create-preview-empty">
                <div className="ms-create-preview-empty__icon">
                  <Video size={24} />
                </div>
                <h3 className="ms-create-preview-empty__title">
                  Your meeting details will appear here
                </h3>
                <p className="ms-create-preview-empty__desc">
                  Submit the form to generate a unique server-side Meeting ID, invite link, and direct room access.
                </p>
              </div>
            )}
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
