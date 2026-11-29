import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';

export default function AdminPortalIndex() {
  const { adminSession, session, studentSession, isRestoring } = useAuth();

  if (isRestoring) {
    return (
      <SafeAreaView style={styles.loadingContainer} edges={['top', 'bottom']}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

  if (adminSession?.user?.role === 'admin') {
    return <Redirect href="/admin-portal/dashboard" />;
  }

  if (studentSession?.user?.role === 'student') {
    return (
      <Redirect
        href={
          studentSession.requiresPasswordChange ? '/change-password' : '/student-dashboard'
        }
      />
    );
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

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
