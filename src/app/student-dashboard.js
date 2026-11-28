import { Redirect } from 'expo-router';
import { useAuth } from '../context/AuthContext';

/**
 * Student dashboard is out of scope; guard ensures teachers or unauthenticated users are redirected.
 */
export default function StudentDashboardGuard() {
  const { session } = useAuth();

  if (session?.user?.role === 'teacher') {
    return (
      <Redirect
        href={session.requiresPasswordChange ? '/change-password' : '/teacher-dashboard'}
      />
    );
  }

  return <Redirect href="/" />;
}
