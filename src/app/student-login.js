import { Redirect } from 'expo-router';
import { useAuth } from '../context/AuthContext';

/**
 * Student login is out of scope; guard ensures authenticated teachers cannot enter student routes.
 */
export default function StudentLoginGuard() {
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
