import { Redirect, useRouter } from 'expo-router';
import NotificationsListView from '../../components/NotificationsListView';
import {
  PortalLoadingView,
  useStudentPortalGuard,
} from '../../components/PortalLayout';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';

export default function StudentNotificationsScreen() {
  const router = useRouter();
  const guard = useStudentPortalGuard();
  const { clearStudentSession } = useAuth();

  if (guard.status === 'loading') {
    return <PortalLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  return (
    <NotificationsListView
      roleLabel="Student"
      dashboardRoute="/student-dashboard"
      token={guard.studentSession.token}
      fetchNotifications={authService.fetchStudentNotifications}
      markRead={authService.markStudentNotificationsRead}
      onAuthInvalid={clearStudentSession}
      onSelectNotification={(item) => {
        if (item?.type === 'session_available' && item?.data?.sessionId) {
          router.push(
            `/student-portal/mark-attendance?sessionId=${encodeURIComponent(item.data.sessionId)}`
          );
        } else if (item?.data?.classId) {
          router.push(
            `/student-portal/class-details?id=${encodeURIComponent(item.data.classId)}`
          );
        }
      }}
    />
  );
}
