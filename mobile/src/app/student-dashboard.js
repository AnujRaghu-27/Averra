import { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Alert,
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
import { formatPortalDate } from '../components/PortalLayout';
import {
  NotificationPermissionCard,
  PortalErrorBanner,
  PortalSuccessBanner,
} from '../components/PortalStatusBanner';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';
import { useForegroundRefresh } from '../hooks/useForegroundRefresh';
import {
  dispatchUnreadLocalAlerts,
  getNotificationPermissionState,
  openSystemNotificationSettings,
  requestNotificationPermission,
} from '../services/notificationService';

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
  const [infoMessage, setInfoMessage] = useState('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [permissionState, setPermissionState] = useState(null);

  const hasValidStudentSession =
    Boolean(studentSession?.token) && studentSession?.user?.role === 'student';
  const hasLoadedRef = useRef(false);

  const loadDashboard = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!hasValidStudentSession) {
        setIsVerifying(false);
        setIsRefreshing(false);
        return;
      }

      if (refreshing) {
        setIsRefreshing(true);
      } else if (!hasLoadedRef.current) {
        setIsVerifying(true);
      }

      try {
        setVerificationError('');
        const data = await verifyStudentAccess();
        setDashboardData(data || null);
        hasLoadedRef.current = true;
        if (Array.isArray(data?.notifications)) {
          dispatchUnreadLocalAlerts(data.notifications).catch(() => {});
        }
      } catch (error) {
        if (error?.isNetworkError) {
          setVerificationError(
            error.message || 'Unable to verify local Student session.'
          );
        } else if (
          error?.code !== 'PASSWORD_CHANGE_REQUIRED' &&
          error?.status !== 401 &&
          error?.status !== 403
        ) {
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

  const loadPermission = useCallback(async () => {
    const state = await getNotificationPermissionState();
    setPermissionState(state);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadPermission();
      loadDashboard();
    }, [loadDashboard, loadPermission])
  );

  useForegroundRefresh(() => {
    loadPermission();
    loadDashboard({ refreshing: true });
  }, hasValidStudentSession);

  useEffect(() => {
    loadPermission();
  }, [loadPermission]);

  if (isRestoring || (hasValidStudentSession && isVerifying && !dashboardData)) {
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
  const classes = Array.isArray(dashboardData?.classes)
    ? dashboardData.classes
    : [];
  const activeSessions = Array.isArray(dashboardData?.activeSessions)
    ? dashboardData.activeSessions
    : [];
  const recentAttendance = Array.isArray(dashboardData?.recentAttendance)
    ? dashboardData.recentAttendance
    : [];
  const unreadNotifications = dashboardData?.unreadNotificationsCount || 0;

  const confirmLogout = () => {
    if (isLoggingOut) {
      return;
    }
    Alert.alert('Log Out', 'Are you sure you want to sign out of Averra?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          setIsLoggingOut(true);
          try {
            await signOutStudent();
            router.replace('/');
          } finally {
            setIsLoggingOut(false);
          }
        },
      },
    ]);
  };

  const handleEnableNotifications = async () => {
    const next = await requestNotificationPermission();
    setPermissionState(next);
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

          <View style={styles.topActions}>
            <Pressable
              onPress={() => router.push('/student-portal/notifications')}
              accessibilityRole="button"
              accessibilityLabel="Notifications"
              style={({ pressed }) => [
                styles.iconPillButton,
                pressed && styles.pillPressed,
              ]}
            >
              <SymbolView
                name="bell.fill"
                size={15}
                tintColor={COLORS.primary}
                fallback={<Text style={styles.bellFallback}>●</Text>}
              />
              {unreadNotifications > 0 ? (
                <View style={styles.badgeCircle}>
                  <Text style={styles.badgeCircleText}>
                    {unreadNotifications > 9 ? '9+' : unreadNotifications}
                  </Text>
                </View>
              ) : null}
            </Pressable>

            <Pressable
              onPress={confirmLogout}
              disabled={isLoggingOut}
              accessibilityRole="button"
              accessibilityLabel="Logout"
              style={({ pressed }) => [
                styles.headerLogoutButton,
                pressed && !isLoggingOut && styles.pillPressed,
              ]}
            >
              <Text style={styles.headerLogoutText}>Logout</Text>
            </Pressable>
          </View>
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

        <PortalErrorBanner
          message={verificationError}
          onRetry={() => loadDashboard()}
        />
        <PortalSuccessBanner
          message={infoMessage}
          onDismiss={() => setInfoMessage('')}
        />

        <NotificationPermissionCard
          permissionState={permissionState}
          onEnable={handleEnableNotifications}
          onOpenSettings={openSystemNotificationSettings}
        />

        {/* Profile Card */}
        <View style={styles.profileCard}>
          <View style={styles.profileTop}>
            <View style={styles.profileTextBlock}>
              <Text style={styles.studentName}>{student.name}</Text>
              <Text style={styles.studentMeta}>
                {student.studentId} • {student.email}
              </Text>
            </View>
            <Pressable
              onPress={() => router.push('/change-password')}
              style={({ pressed }) => [
                styles.smallOutlineBtn,
                pressed && styles.pillPressed,
              ]}
            >
              <Text style={styles.smallOutlineText}>Password</Text>
            </Pressable>
          </View>
        </View>

        {/* Quick Actions */}
        <View style={styles.quickActionsRow}>
          <Pressable
            onPress={() => router.push('/student-portal/mark-attendance')}
            style={({ pressed }) => [
              styles.primaryActionCard,
              pressed && styles.primaryActionPressed,
            ]}
          >
            <Text style={styles.primaryActionTitle}>Mark Attendance</Text>
            <Text style={styles.primaryActionSub}>
              {activeSessions.length > 0
                ? `${activeSessions.length} active session(s)`
                : 'Check open sessions'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push('/student-portal/classes')}
            style={({ pressed }) => [
              styles.secondaryActionCard,
              pressed && styles.pillPressed,
            ]}
          >
            <Text style={styles.secondaryActionTitle}>All Classes</Text>
            <Text style={styles.secondaryActionSub}>
              {classes.length} available
            </Text>
          </Pressable>
        </View>

        {/* Open Attendance Sessions */}
        {activeSessions.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionTitle}>Open Attendance Sessions</Text>
            {activeSessions.map((sess) => (
              <Pressable
                key={sess.id}
                onPress={() =>
                  router.push(
                    `/student-portal/mark-attendance?sessionId=${encodeURIComponent(sess.id)}`
                  )
                }
                style={({ pressed }) => [
                  styles.liveCard,
                  sess.alreadyMarked && styles.liveCardDone,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={styles.liveCardTop}>
                  <Text style={styles.liveClass}>{sess.subjectName}</Text>
                  <View
                    style={[
                      styles.liveBadge,
                      sess.alreadyMarked && styles.liveBadgeDone,
                    ]}
                  >
                    <Text
                      style={[
                        styles.liveBadgeText,
                        sess.alreadyMarked && styles.liveBadgeDoneText,
                      ]}
                    >
                      {sess.alreadyMarked ? 'Marked Present' : 'Action Needed'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.liveSub}>
                  {sess.topic} • {sess.teacherName}
                  {sess.alreadyMarked
                    ? ' • Attendance recorded'
                    : ' • Tap to enter current code'}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Attendance Summary */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Attendance Summary</Text>
            <Pressable onPress={() => router.push('/student-portal/attendance')}>
              <Text style={styles.linkText}>Full History</Text>
            </Pressable>
          </View>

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

        {/* Institution Classes */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>All Classes</Text>
            <Pressable onPress={() => router.push('/student-portal/classes')}>
              <Text style={styles.linkText}>View All</Text>
            </Pressable>
          </View>

          {classes.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No classes available yet</Text>
              <Text style={styles.emptySubtitle}>
                Classes created by teachers automatically appear here for your attendance.
              </Text>
            </View>
          ) : (
            classes.map((cls) => (
              <Pressable
                key={cls.id}
                onPress={() =>
                  router.push(
                    `/student-portal/class-details?id=${encodeURIComponent(cls.id)}`
                  )
                }
                style={({ pressed }) => [
                  styles.classCard,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={styles.classCardTop}>
                  <Text style={styles.classTitle}>{cls.subjectName}</Text>
                  <Text style={styles.classPercent}>
                    {cls.attendance?.percentage === null
                      ? 'New'
                      : `${cls.attendance.attended}/${cls.attendance.total} • ${cls.attendance.percentage}%`}
                  </Text>
                </View>
                <Text style={styles.classMeta}>
                  {cls.topic} • {cls.teacherName}
                </Text>
              </Pressable>
            ))
          )}
        </View>

        {/* Recent Attendance */}
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Recent Attendance</Text>
          {recentAttendance.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No recent attendance records</Text>
              <Text style={styles.emptySubtitle}>
                Sessions and attendance status records across your classes appear here.
              </Text>
            </View>
          ) : (
            recentAttendance.slice(0, 5).map((rec) => {
              const present = rec.status === 'present';
              return (
                <View key={rec.id} style={styles.historyRow}>
                  <View style={styles.historyCopy}>
                    <Text style={styles.historyClass}>{rec.subjectName}</Text>
                    <Text style={styles.historyDate}>
                      {formatPortalDate(rec.markedAt || rec.sessionStartedAt, {
                        includeTime: true,
                      }) || ''}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.markPill,
                      present ? styles.markPresent : styles.markAbsent,
                    ]}
                  >
                    <Text
                      style={[
                        styles.markText,
                        present ? styles.markPresentText : styles.markAbsentText,
                      ]}
                    >
                      {present ? 'Present' : 'Absent'}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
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
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
    gap: SPACING.md,
  },
  scrollContentCompact: {
    paddingTop: SPACING.sm,
    gap: SPACING.sm + 4,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconPillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bellFallback: { color: COLORS.primary, fontSize: 13 },
  badgeCircle: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeCircleText: { color: COLORS.textOnPrimary, fontSize: 11, fontWeight: '700' },
  headerLogoutButton: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  pillPressed: { backgroundColor: COLORS.surfaceMuted },
  headerLogoutText: { color: COLORS.primary, fontSize: 13.5, fontWeight: '600' },
  titleBlock: { gap: SPACING.xs },
  statusPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    backgroundColor: COLORS.surfaceMuted,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#16A34A',
  },
  statusPillText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  heading: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
  },
  headingCompact: { fontSize: 25 },
  profileCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md + 2,
  },
  profileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  profileTextBlock: { flex: 1, gap: 2 },
  studentName: { fontSize: 18, fontWeight: '700', color: COLORS.textPrimary },
  studentMeta: { fontSize: 13, color: COLORS.textSecondary },
  smallOutlineBtn: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  smallOutlineText: { fontSize: 12.5, fontWeight: '600', color: COLORS.primary },
  quickActionsRow: { flexDirection: 'row', gap: SPACING.sm + 2 },
  primaryActionCard: {
    flex: 1,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    padding: SPACING.md,
    gap: 3,
  },
  primaryActionPressed: { backgroundColor: COLORS.primaryPressed },
  primaryActionTitle: { color: COLORS.textOnPrimary, fontSize: 15, fontWeight: '700' },
  primaryActionSub: { color: '#DBEAFE', fontSize: 12 },
  secondaryActionCard: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    gap: 3,
  },
  secondaryActionTitle: { color: COLORS.primary, fontSize: 15, fontWeight: '700' },
  secondaryActionSub: { color: COLORS.textSecondary, fontSize: 12 },
  sectionBlock: { gap: SPACING.sm },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 16.5, fontWeight: '700', color: COLORS.textPrimary },
  linkText: { fontSize: 13.5, fontWeight: '700', color: COLORS.primary },
  liveCard: {
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    borderColor: '#93C5FD',
    backgroundColor: '#EFF6FF',
    padding: SPACING.md,
    gap: 4,
  },
  liveCardDone: {
    borderColor: '#86EFAC',
    backgroundColor: '#F0FDF4',
  },
  cardPressed: { opacity: 0.85 },
  liveCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  liveClass: { fontSize: 15.5, fontWeight: '700', color: COLORS.textPrimary, flex: 1 },
  liveBadge: {
    borderRadius: RADII.pill,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  liveBadgeDone: { backgroundColor: '#DCFCE7' },
  liveBadgeText: { fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' },
  liveBadgeDoneText: { color: '#15803D' },
  liveSub: { fontSize: 13, color: COLORS.textSecondary },
  summaryGrid: { flexDirection: 'row', gap: 10 },
  metricCard: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: 12,
    alignItems: 'center',
  },
  metricValue: { fontSize: 21, fontWeight: '700', color: COLORS.primary },
  metricLabel: { fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' },
  classCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    gap: 4,
  },
  classCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  classTitle: { fontSize: 15.5, fontWeight: '700', color: COLORS.textPrimary, flex: 1 },
  classPercent: { fontSize: 13.5, fontWeight: '700', color: COLORS.primary },
  classMeta: { fontSize: 13, color: COLORS.textSecondary },
  historyRow: {
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  historyCopy: { flex: 1, gap: 2 },
  historyClass: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  historyDate: { fontSize: 12, color: COLORS.textSecondary },
  markPill: {
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  markPresent: { backgroundColor: '#DCFCE7' },
  markAbsent: { backgroundColor: '#FEE2E2' },
  markText: { fontSize: 12, fontWeight: '700' },
  markPresentText: { color: '#15803D' },
  markAbsentText: { color: '#B91C1C' },
  emptyCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md + 2,
    gap: 4,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: '700', color: COLORS.textPrimary },
  emptySubtitle: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 18 },
});
