import { useCallback, useEffect, useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from '../components/AverraLogo';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';

export default function StudentDashboardScreen() {
  const router = useRouter();
  const {
    studentSession,
    session,
    adminSession,
    isRestoring,
    verifyStudentAccess,
    signOutStudent,
  } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [isVerifying, setIsVerifying] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dashboardData, setDashboardData] = useState(null);
  const [verificationError, setVerificationError] = useState('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const hasValidStudentSession =
    Boolean(studentSession?.token) && studentSession?.user?.role === 'student';

  const loadDashboard = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!hasValidStudentSession) {
        setIsVerifying(false);
        setIsRefreshing(false);
        return;
      }

      if (refreshing) {
        setIsRefreshing(true);
      } else {
        setIsVerifying(true);
      }

      try {
        setVerificationError('');
        const data = await verifyStudentAccess();
        setDashboardData(data || null);
      } catch (error) {
        if (error?.isNetworkError) {
          setVerificationError(
            error.message || 'Unable to reach the Averra server.'
          );
        } else if (error?.code !== 'PASSWORD_CHANGE_REQUIRED' && error?.status !== 401 && error?.status !== 403) {
          setVerificationError(
            error?.message || 'Unable to load Student Dashboard.'
          );
        }
      } finally {
        setIsVerifying(false);
        setIsRefreshing(false);
      }
    },
    [hasValidStudentSession, verifyStudentAccess]
  );

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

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
    return <Redirect href="/teacher-dashboard" />;
  }

  if (!studentSession || studentSession.user?.role !== 'student') {
    return <Redirect href="/" />;
  }

  const student = dashboardData?.student || studentSession.user;
  const attendanceSummary = dashboardData?.attendanceSummary || null;
  const enrolledClasses = Array.isArray(dashboardData?.classes)
    ? dashboardData.classes
    : [];
  const recentAttendance = Array.isArray(dashboardData?.recentAttendance)
    ? dashboardData.recentAttendance
    : [];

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
      <View style={styles.ambientTopRight} pointerEvents="none" />
      <View style={styles.ambientBottomLeft} pointerEvents="none" />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding },
          isCompact && styles.scrollContentCompact,
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadDashboard({ refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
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

        <View style={styles.titleBlock}>
          <View style={styles.statusPill}>
            <View style={styles.statusDot} />
            <Text style={styles.statusPillText}>Student • Active Session</Text>
          </View>

          <Text style={[styles.heading, isCompact && styles.headingCompact]}>
            Student Dashboard
          </Text>
        </View>

        {verificationError ? (
          <View style={styles.errorBanner} accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>{verificationError}</Text>
            <Pressable
              onPress={() => loadDashboard()}
              accessibilityRole="button"
              accessibilityLabel="Retry loading dashboard"
              style={({ pressed }) => [
                styles.retryButton,
                pressed && styles.retryButtonPressed,
              ]}
            >
              <Text style={styles.retryButtonText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.profileCard}>
          <Text style={styles.studentName}>{student.name}</Text>

          <View style={styles.divider} />

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Student ID</Text>
            <Text style={styles.detailValue}>{student.studentId}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Institutional Email</Text>
            <Text style={styles.detailValue} numberOfLines={1}>
              {student.email}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Account Status</Text>
            <View style={styles.activeBadge}>
              <Text style={styles.activeBadgeText}>
                {student.status === 'active' ? 'Active' : student.status}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Attendance Summary</Text>
          {attendanceSummary && typeof attendanceSummary.percentage === 'number' ? (
            <View style={styles.summaryGrid}>
              <View style={styles.metricCard}>
                <Text style={styles.metricValue}>
                  {attendanceSummary.percentage}%
                </Text>
                <Text style={styles.metricLabel}>Overall</Text>
              </View>
              <View style={styles.metricCard}>
                <Text style={styles.metricValue}>
                  {attendanceSummary.attended ?? 0}
                </Text>
                <Text style={styles.metricLabel}>Attended</Text>
              </View>
              <View style={styles.metricCard}>
                <Text style={styles.metricValue}>
                  {attendanceSummary.total ?? 0}
                </Text>
                <Text style={styles.metricLabel}>Total</Text>
              </View>
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No attendance summary yet</Text>
              <Text style={styles.emptySubtitle}>
                Your overall attendance percentage will appear once sessions are recorded.
              </Text>
            </View>
          )}
        </View>

        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Enrolled Classes</Text>
          {enrolledClasses.length > 0 ? (
            <View style={styles.listStack}>
              {enrolledClasses.map((course, index) => (
                <View key={course.id || course.code || index} style={styles.itemCard}>
                  <Text style={styles.itemTitle}>{course.name || course.title}</Text>
                  {course.code ? (
                    <Text style={styles.itemMeta}>{course.code}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No enrolled classes yet</Text>
              <Text style={styles.emptySubtitle}>
                Classes you are enrolled in will appear here once assigned.
              </Text>
            </View>
          )}
        </View>

        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Recent Attendance</Text>
          {recentAttendance.length > 0 ? (
            <View style={styles.listStack}>
              {recentAttendance.map((entry, index) => (
                <View key={entry.id || index} style={styles.itemCardRow}>
                  <View style={styles.itemTextGroup}>
                    <Text style={styles.itemTitle}>{entry.courseName || entry.className}</Text>
                    {entry.date ? (
                      <Text style={styles.itemMeta}>{entry.date}</Text>
                    ) : null}
                  </View>
                  <View style={styles.activeBadge}>
                    <Text style={styles.activeBadgeText}>{entry.status}</Text>
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No recent attendance records</Text>
              <Text style={styles.emptySubtitle}>
                Recent check-ins and session status updates will appear here.
              </Text>
            </View>
          )}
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
            accessibilityLabel="Log Out of Student Dashboard"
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
      </ScrollView>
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
  scrollContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
  },
  scrollContentCompact: {
    paddingTop: SPACING.sm + 4,
    paddingBottom: SPACING.lg,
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
  titleBlock: {
    marginTop: SPACING.lg,
    marginBottom: SPACING.md + 4,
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: '#B91C1C',
  },
  retryButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: RADII.pill,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  retryButtonPressed: {
    backgroundColor: '#FEE2E2',
  },
  retryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  profileCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.xl,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  studentName: {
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
    gap: SPACING.md,
    paddingVertical: SPACING.xs + 2,
  },
  detailLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  detailValue: {
    flexShrink: 1,
    textAlign: 'right',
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
    textTransform: 'capitalize',
  },
  sectionBlock: {
    marginBottom: SPACING.md + 4,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm + 2,
    marginLeft: 2,
  },
  summaryGrid: {
    flexDirection: 'row',
    gap: SPACING.sm + 2,
  },
  metricCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    paddingVertical: SPACING.md,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.primary,
  },
  metricLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.md,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  listStack: {
    gap: SPACING.sm,
  },
  itemCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.md,
  },
  itemCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.md,
  },
  itemTextGroup: {
    flex: 1,
    paddingRight: SPACING.sm,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  itemMeta: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  actionsStack: {
    gap: SPACING.sm + 2,
    marginTop: SPACING.xs,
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
