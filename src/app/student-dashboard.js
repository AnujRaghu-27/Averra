import { useEffect, useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';

/**
 * Stage 2 route guard for Student Dashboard access.
 * Enforces authentication, Student role, completed initial password change, and backend verification.
 */
export default function StudentDashboardGuardScreen() {
  const router = useRouter();
  const {
    studentSession,
    session,
    adminSession,
    isRestoring,
    verifyStudentAccess,
    signOutStudent,
  } = useAuth();

  const [isVerifying, setIsVerifying] = useState(true);
  const [verificationError, setVerificationError] = useState('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const hasValidStudentSession =
    Boolean(studentSession?.token) &&
    studentSession?.user?.role === 'student' &&
    !studentSession?.requiresPasswordChange;

  useEffect(() => {
    let isMounted = true;

    async function checkBackendAccess() {
      if (!hasValidStudentSession) {
        if (isMounted) {
          setIsVerifying(false);
        }
        return;
      }

      try {
        setVerificationError('');
        await verifyStudentAccess();
      } catch (error) {
        if (isMounted && error?.isNetworkError) {
          setVerificationError(
            error.message || 'Unable to verify Student session with server.'
          );
        }
      } finally {
        if (isMounted) {
          setIsVerifying(false);
        }
      }
    }

    checkBackendAccess();

    return () => {
      isMounted = false;
    };
  }, [hasValidStudentSession, verifyStudentAccess]);

  if (isRestoring || (hasValidStudentSession && isVerifying)) {
    return (
      <SafeAreaView style={styles.loadingContainer} edges={['top', 'bottom']}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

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

  if (!studentSession || studentSession.user?.role !== 'student') {
    return <Redirect href="/" />;
  }

  if (studentSession.requiresPasswordChange) {
    return <Redirect href="/change-password" />;
  }

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await signOutStudent();
      router.replace('/');
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.container}>
        <Text style={styles.title}>Student Session Verified</Text>
        <Text style={styles.subtitle}>
          {studentSession.user.name} ({studentSession.user.studentId})
        </Text>
        {verificationError ? (
          <Text style={styles.errorText}>{verificationError}</Text>
        ) : null}
        <Pressable
          onPress={handleLogout}
          disabled={isLoggingOut}
          accessibilityRole="button"
          accessibilityLabel="Log Out"
          style={styles.logoutButton}
        >
          <Text style={styles.logoutText}>
            {isLoggingOut ? 'Logging out...' : 'Log Out'}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  subtitle: {
    marginTop: SPACING.sm,
    fontSize: 15,
    color: COLORS.textSecondary,
  },
  errorText: {
    marginTop: SPACING.md,
    fontSize: 13,
    color: '#B91C1C',
    textAlign: 'center',
  },
  logoutButton: {
    marginTop: SPACING.lg,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.xl,
  },
  logoutText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
  },
});
