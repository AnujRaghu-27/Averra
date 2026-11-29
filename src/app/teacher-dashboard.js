import { useEffect, useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from '../components/AverraLogo';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';

export default function TeacherDashboardScreen() {
  const router = useRouter();
  const {
    session,
    studentSession,
    adminSession,
    isRestoring,
    verifyTeacherAccess,
    signOut,
  } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [isVerifying, setIsVerifying] = useState(true);
  const [verificationError, setVerificationError] = useState('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const hasValidTeacherSession =
    Boolean(session?.token) && session?.user?.role === 'teacher';

  useEffect(() => {
    let isMounted = true;

    async function checkBackendAccess() {
      if (!hasValidTeacherSession) {
        if (isMounted) {
          setIsVerifying(false);
        }
        return;
      }

      try {
        setVerificationError('');
        await verifyTeacherAccess();
      } catch (error) {
        if (isMounted && error?.isNetworkError) {
          setVerificationError(
            error.message || 'Unable to verify session with server.'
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
  }, [hasValidTeacherSession, verifyTeacherAccess]);

  if (isRestoring || (hasValidTeacherSession && isVerifying)) {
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
    return <Redirect href="/student-dashboard" />;
  }

  if (!session || session.user?.role !== 'teacher') {
    return <Redirect href="/" />;
  }

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await signOut();
      router.replace('/');
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.ambientTopRight} pointerEvents="none" />
      <View style={styles.ambientBottomLeft} pointerEvents="none" />

      <View
        style={[
          styles.container,
          { paddingHorizontal: horizontalPadding },
          isCompact && styles.containerCompact,
        ]}
      >
        <View style={styles.topRow}>
          <AverraLogo compact={isCompact} />

          <Pressable
            onPress={handleLogout}
            disabled={isLoggingOut}
            accessibilityRole="button"
            accessibilityLabel="Logout"
            style={({ pressed }) => [
              styles.headerLogoutButton,
              pressed && !isLoggingOut && styles.headerLogoutPressed,
            ]}
          >
            <SymbolView
              name="rectangle.portrait.and.arrow.right"
              size={15}
              tintColor={COLORS.primary}
              fallback={<Text style={styles.logoutFallbackIcon}>↩</Text>}
            />
            <Text style={styles.headerLogoutText}>Logout</Text>
          </Pressable>
        </View>

        <View style={styles.mainContent}>
          <View style={styles.titleBlock}>
            <View style={styles.statusPill}>
              <View style={styles.statusDot} />
              <Text style={styles.statusPillText}>Teacher • Active Session</Text>
            </View>

            <Text style={[styles.heading, isCompact && styles.headingCompact]}>
              Teacher Dashboard
            </Text>
          </View>

          {verificationError ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{verificationError}</Text>
            </View>
          ) : null}

          <View style={styles.profileCard}>
            <Text style={styles.teacherName}>{session.user.name}</Text>

            <View style={styles.divider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Teacher ID</Text>
              <Text style={styles.detailValue}>{session.user.teacherId}</Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Institutional Email</Text>
              <Text style={styles.detailValue}>{session.user.email}</Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Account Status</Text>
              <View style={styles.activeBadge}>
                <Text style={styles.activeBadgeText}>Active</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.actionsStack}>
          <Pressable
            onPress={() => router.push('/change-password')}
            disabled={isLoggingOut}
            accessibilityRole="button"
            accessibilityLabel="Change Password"
            style={({ pressed }) => [
              styles.changePasswordButton,
              pressed && !isLoggingOut && styles.changePasswordButtonPressed,
            ]}
          >
            <Text style={styles.changePasswordButtonText}>Change Password</Text>
          </Pressable>

          <Pressable
            onPress={handleLogout}
            disabled={isLoggingOut}
            accessibilityRole="button"
            accessibilityLabel="Log Out of Teacher Dashboard"
            style={({ pressed }) => [
              styles.logoutButton,
              pressed && !isLoggingOut && styles.logoutButtonPressed,
              isLoggingOut && styles.logoutButtonDisabled,
            ]}
          >
            {isLoggingOut ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={COLORS.primary} />
                <Text style={styles.logoutButtonText}>Logging out...</Text>
              </View>
            ) : (
              <Text style={styles.logoutButtonText}>Log Out</Text>
            )}
          </Pressable>
        </View>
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
  ambientTopRight: {
    position: 'absolute',
    top: -140,
    right: -120,
    width: 320,
    height: 320,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    opacity: 0.4,
  },
  ambientBottomLeft: {
    position: 'absolute',
    bottom: -150,
    left: -130,
    width: 300,
    height: 300,
    borderRadius: RADII.pill,
    backgroundColor: '#E0E7FF',
    opacity: 0.35,
  },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    justifyContent: 'space-between',
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
  },
  containerCompact: {
    paddingTop: SPACING.sm + 4,
    paddingBottom: SPACING.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLogoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md - 2,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  headerLogoutPressed: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.borderStrong,
  },
  logoutFallbackIcon: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.primary,
  },
  headerLogoutText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.primary,
  },
  mainContent: {
    flex: 1,
    justifyContent: 'center',
    paddingBottom: SPACING.lg,
  },
  titleBlock: {
    marginBottom: SPACING.lg,
  },
  statusPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginBottom: SPACING.md,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    marginRight: SPACING.sm,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  heading: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.7,
  },
  headingCompact: {
    fontSize: 25,
  },
  errorBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 19,
    color: '#B91C1C',
  },
  profileCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.xl,
    padding: SPACING.lg,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  teacherName: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.4,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.md,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.xs + 2,
  },
  detailLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  activeBadge: {
    backgroundColor: COLORS.surfaceMuted,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
  },
  activeBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  actionsStack: {
    gap: SPACING.sm + 2,
  },
  changePasswordButton: {
    width: '100%',
    height: 54,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 3,
  },
  changePasswordButtonPressed: {
    backgroundColor: COLORS.primaryPressed,
    transform: [{ scale: 0.985 }],
  },
  changePasswordButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
  },
  logoutButton: {
    width: '100%',
    height: 54,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 1,
  },
  logoutButtonPressed: {
    backgroundColor: COLORS.surfaceMuted,
    transform: [{ scale: 0.985 }],
  },
  logoutButtonDisabled: {
    opacity: 0.7,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  logoutButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.primary,
  },
});
