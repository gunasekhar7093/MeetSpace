import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAppContext';
import { hasActiveRoomSession } from '../utils/roomSession';

// Route-level code splitting using React.lazy
const LoginPage = lazy(() =>
  import('../pages/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import('../pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const ForgotPasswordPage = lazy(() =>
  import('../pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = lazy(() =>
  import('../pages/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
);
const DashboardPage = lazy(() =>
  import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const CreateMeetingPage = lazy(() =>
  import('../pages/CreateMeetingPage').then((m) => ({ default: m.CreateMeetingPage }))
);
const JoinMeetingPage = lazy(() =>
  import('../pages/JoinMeetingPage').then((m) => ({ default: m.JoinMeetingPage }))
);
const MeetingRoomPage = lazy(() =>
  import('../pages/MeetingRoomPage').then((m) => ({ default: m.MeetingRoomPage }))
);
const MeetingHistoryPage = lazy(() =>
  import('../pages/MeetingHistoryPage').then((m) => ({ default: m.MeetingHistoryPage }))
);
const ProfilePage = lazy(() =>
  import('../pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const SettingsPage = lazy(() =>
  import('../pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const NotFoundPage = lazy(() =>
  import('../pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);

function SessionLoader() {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-app)',
        color: 'var(--text-secondary)',
        fontSize: 15,
        fontWeight: 500,
      }}
    >
      Loading MeetSpace...
    </div>
  );
}

function ProtectedRoute({ children }) {
  const { isAuthenticated, isAuthLoading } = useAuth();
  const location = useLocation();

  if (isAuthLoading) {
    return <SessionLoader />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}

function PublicOnlyRoute({ children }) {
  const { isAuthenticated, isAuthLoading } = useAuth();
  const location = useLocation();

  if (isAuthLoading) {
    return <SessionLoader />;
  }

  if (isAuthenticated) {
    const from = location.state?.from;
    const redirectTo = from?.pathname
      ? `${from.pathname}${from.search || ''}`
      : '/dashboard';
    return <Navigate to={redirectTo} replace />;
  }

  return children;
}

function MeetingRoomEntry() {
  const { meetingId } = useParams();
  const location = useLocation();

  const hasApprovedEntry = Boolean(
    location.state?.fromPrejoin ||
      location.state?.directJoin ||
      location.state?.preloadedMeeting ||
      (meetingId && hasActiveRoomSession(meetingId))
  );

  if (!hasApprovedEntry) {
    const target = meetingId
      ? `/join-meeting/${encodeURIComponent(meetingId)}`
      : '/join-meeting';
    return <Navigate to={target} replace />;
  }

  const normalizedMeetingId = String(meetingId || '').trim().toLowerCase();
  return <MeetingRoomPage key={normalizedMeetingId || 'no-meeting'} />;
}

export function AppRoutes() {
  return (
    <Suspense fallback={<SessionLoader />}>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />

        {/* Public Authentication Routes */}
        <Route
          path="/login"
          element={
            <PublicOnlyRoute>
              <LoginPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/register"
          element={
            <PublicOnlyRoute>
              <RegisterPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <PublicOnlyRoute>
              <ForgotPasswordPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/reset-password"
          element={
            <PublicOnlyRoute>
              <ResetPasswordPage />
            </PublicOnlyRoute>
          }
        />

        {/* Protected Workspace Routes */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/create-meeting"
          element={
            <ProtectedRoute>
              <CreateMeetingPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/join-meeting"
          element={
            <ProtectedRoute>
              <JoinMeetingPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/join-meeting/:meetingId"
          element={
            <ProtectedRoute>
              <JoinMeetingPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/room"
          element={
            <ProtectedRoute>
              <MeetingRoomEntry />
            </ProtectedRoute>
          }
        />
        <Route
          path="/room/:meetingId"
          element={
            <ProtectedRoute>
              <MeetingRoomEntry />
            </ProtectedRoute>
          }
        />
        <Route
          path="/history"
          element={
            <ProtectedRoute>
              <MeetingHistoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <ProfilePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <SettingsPage />
            </ProtectedRoute>
          }
        />

        {/* Fallback */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

export default AppRoutes;
