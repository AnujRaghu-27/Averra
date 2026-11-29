import { Redirect, useRouter } from 'expo-router';
import NotificationsListView from '../../components/NotificationsListView';
import {
  PortalLoadingView,
  useTeacherPortalGuard,
} from '../../components/PortalLayout';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';

export default function TeacherNotificationsScreen() {
  const router = useRouter();
  const guard = useTeacherPortalGuard();
  const { clearLocalSession } = useAuth();

  if (guard.status === 'loading') {
    return <PortalLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  return (
    <NotificationsListView
      roleLabel="Teacher"
      dashboardRoute="/teacher-dashboard"
      token={guard.teacherSession.token}
      fetchNotifications={authService.fetchTeacherNotifications}
      markRead={authService.markTeacherNotificationsRead}
      onAuthInvalid={clearLocalSession}
      onSelectNotification={(item) => {
        if (item?.data?.sessionId) {
          router.push(`/teacher-portal/session?id=${encodeURIComponent(item.data.sessionId)}`);
        } else if (item?.data?.classId) {
          router.push(`/teacher-portal/class-details?id=${encodeURIComponent(item.data.classId)}`);
        }
      }}
    />
  );
}
