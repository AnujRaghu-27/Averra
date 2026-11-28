import { Redirect } from 'expo-router';
import { useAuth } from '../context/AuthContext';

/**
 * Student dashboard is out of scope; guard prevents cross-role access from Teacher or Admin sessions.
 */
export default function StudentDashboardGuard() {
  const { session, adminSession } = useAuth();

  if (adminSession?.user?.role === 'admin') {
    return <Redirect href="/admin-portal/dashboard" />;
  }

  if (session?.user?.role === 'teacher') {
    return (
      <Redirect
        href={session.requiresPasswordChange ? '/change-password' : '/teacher-dashboard'}
      />
    );
  }

  return <Redirect href="/" />;
}
