import { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from '../components/AverraLogo';
import { formatPortalDate } from '../components/PortalLayout';
import {
  NotificationPermissionCard,
  PortalErrorBanner,
} from '../components/PortalStatusBanner';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';
import { useForegroundRefresh } from '../hooks/useForegroundRefresh';
import { authService } from '../services/authService';
import {
  dispatchUnreadLocalAlerts,
  getNotificationPermissionState,
  openSystemNotificationSettings,
  requestNotificationPermission,
} from '../services/notificationService';

const ROTATION_PRESETS = [15, 30, 60];

export default function TeacherDashboardScreen() {
  const router = useRouter();
  const {
    session,
    studentSession,
    adminSession,
    isRestoring,
    verifyTeacherAccess,
    signOut,
    clearLocalSession,
  } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [isVerifying, setIsVerifying] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dashboardData, setDashboardData] = useState(null);
  const [verificationError, setVerificationError] = useState('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [permissionState, setPermissionState] = useState(null);

  // Quick Create Class modal (Subject Name + Topic only)
  const [isCreateVisible, setIsCreateVisible] = useState(false);
  const [subjectName, setSubjectName] = useState('');
  const [topic, setTopic] = useState('');
  const [createError, setCreateError] = useState('');
  const [isCreatingClass, setIsCreatingClass] = useState(false);

  // Quick Start Attendance modal
  const [isStartModalVisible, setIsStartModalVisible] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [intervalSeconds, setIntervalSeconds] = useState(30);
  const [startError, setStartError] = useState('');
  const [isStartingSession, setIsStartingSession] = useState(false);

  const hasValidTeacherSession =
    Boolean(session?.token) && session?.user?.role === 'teacher';
  const hasLoadedRef = useRef(false);

  const loadDashboard = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!hasValidTeacherSession) {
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
        const data = await verifyTeacherAccess();
        setDashboardData(data || null);
        hasLoadedRef.current = true;
        if (Array.isArray(data?.notifications)) {
          dispatchUnreadLocalAlerts(data.notifications).catch(() => {});
        }
      } catch (error) {
        if (error?.isNetworkError) {
          setVerificationError(
            error.message || 'Unable to verify local Teacher session.'
          );
        } else if (error?.status !== 401 && error?.status !== 403) {
          setVerificationError(
            error?.message || 'Unable to load Teacher Dashboard.'
          );
        }
      } finally {
        setIsVerifying(false);
        setIsRefreshing(false);
      }
    },
    [hasValidTeacherSession, verifyTeacherAccess]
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
  }, hasValidTeacherSession);

  useEffect(() => {
    loadPermission();
  }, [loadPermission]);

  if (isRestoring || (hasValidTeacherSession && isVerifying && !dashboardData)) {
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

  const teacher = dashboardData?.teacher || session.user;
  const summary = dashboardData?.summary || {
    totalClasses: 0,
    activeClasses: 0,
    archivedClasses: 0,
    totalEnrolledStudents: 0,
    activeSessionsCount: 0,
    totalSessionsCount: 0,
  };
  const activeSessions = Array.isArray(dashboardData?.activeSessions)
    ? dashboardData.activeSessions
    : [];
  const classes = Array.isArray(dashboardData?.classes)
    ? dashboardData.classes
    : [];
  const activeClassesOnly = classes.filter((c) => c.status === 'active');
  const recentActivity = Array.isArray(dashboardData?.recentActivity)
    ? dashboardData.recentActivity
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
            await signOut();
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

  const handleCreateClass = async () => {
    if (isCreatingClass) {
      return;
    }
    if (subjectName.trim().length < 2) {
      setCreateError('Subject name must be at least 2 characters.');
      return;
    }
    if (topic.trim().length < 2) {
      setCreateError('Topic being taught is required.');
      return;
    }

    setCreateError('');
    setIsCreatingClass(true);
    try {
      const res = await authService.createTeacherClass(session.token, {
        subjectName: subjectName.trim(),
        topic: topic.trim(),
      });
      setIsCreateVisible(false);
      setSubjectName('');
      setTopic('');
      await loadDashboard({ refreshing: true });
      if (res?.class?.id) {
        router.push(`/teacher-portal/class-details?id=${encodeURIComponent(res.class.id)}`);
      }
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await clearLocalSession();
        return;
      }
      setCreateError(error?.message || 'Unable to create class.');
    } finally {
      setIsCreatingClass(false);
    }
  };

  const openStartModal = () => {
    const available = activeClassesOnly.filter((c) => !c.activeSession);
    if (available.length === 0) {
      if (activeClassesOnly.length === 0) {
        Alert.alert(
          'No Active Classes',
          'Create a class first before starting an attendance session.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Create Class', onPress: () => setIsCreateVisible(true) },
          ]
        );
      } else {
        const firstActive = activeSessions[0];
        if (firstActive) {
          router.push(`/teacher-portal/session?id=${encodeURIComponent(firstActive.id)}`);
        }
      }
      return;
    }
    setSelectedClassId(available[0].id);
    setStartError('');
    setIsStartModalVisible(true);
  };

  const handleStartSession = async () => {
    if (isStartingSession || !selectedClassId) {
      return;
    }
    setStartError('');
    setIsStartingSession(true);
    try {
      const data = await authService.startTeacherAttendanceSession(
        session.token,
        selectedClassId,
        { rotationIntervalSeconds: intervalSeconds }
      );
      setIsStartModalVisible(false);
      await loadDashboard({ refreshing: true });
      if (data?.session?.id) {
        router.push(`/teacher-portal/session?id=${encodeURIComponent(data.session.id)}`);
      }
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await clearLocalSession();
        return;
      }
      setStartError(error?.message || 'Unable to start attendance session.');
    } finally {
      setIsStartingSession(false);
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

          <View style={styles.topActions}>
            <Pressable
              onPress={() => router.push('/teacher-portal/notifications')}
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
            <Text style={styles.statusPillText}>Teacher • Active Session</Text>
          </View>
          <Text style={[styles.heading, isCompact && styles.headingCompact]}>
            Teacher Dashboard
          </Text>
        </View>

        <PortalErrorBanner
          message={verificationError}
          onRetry={() => loadDashboard()}
        />

        <NotificationPermissionCard
          permissionState={permissionState}
          onEnable={handleEnableNotifications}
          onOpenSettings={openSystemNotificationSettings}
        />

        {/* Profile Card */}
        <View style={styles.profileCard}>
          <View style={styles.profileHeader}>
            <View style={styles.profileTextBlock}>
              <Text style={styles.teacherName}>{teacher.name}</Text>
              <Text style={styles.teacherMeta}>
                {teacher.teacherId} • {teacher.email}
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

        {/* Live Metrics */}
        <View style={styles.statsGrid}>
          <StatCard label="Total Classes" value={summary.totalClasses} />
          <StatCard label="Students" value={summary.totalEnrolledStudents} />
          <StatCard label="Active Sessions" value={summary.activeSessionsCount} highlight />
          <StatCard label="Total Sessions" value={summary.totalSessionsCount} />
        </View>

        {/* Quick Actions */}
        <View style={styles.quickActionsRow}>
          <Pressable
            onPress={() => {
              setCreateError('');
              setIsCreateVisible(true);
            }}
            style={({ pressed }) => [
              styles.primaryActionCard,
              pressed && styles.primaryActionPressed,
            ]}
          >
            <Text style={styles.primaryActionTitle}>+ Create Class</Text>
            <Text style={styles.primaryActionSub}>Visible to all students</Text>
          </Pressable>

          <Pressable
            onPress={openStartModal}
            style={({ pressed }) => [
              styles.secondaryActionCard,
              pressed && styles.pillPressed,
            ]}
          >
            <Text style={styles.secondaryActionTitle}>Start Attendance</Text>
            <Text style={styles.secondaryActionSub}>Live rotating OTP</Text>
          </Pressable>
        </View>

        {/* Active Sessions */}
        {activeSessions.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionTitle}>Live Attendance Sessions</Text>
            {activeSessions.map((sess) => (
              <Pressable
                key={sess.id}
                onPress={() =>
                  router.push(`/teacher-portal/session?id=${encodeURIComponent(sess.id)}`)
                }
                style={({ pressed }) => [
                  styles.liveSessionCard,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={styles.liveSessionTop}>
                  <View style={styles.liveTag}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveTagText}>LIVE</Text>
                  </View>
                  <Text style={styles.liveCodeChip}>Code: {sess.currentCode}</Text>
                </View>
                <Text style={styles.liveClassName}>{sess.subjectName}</Text>
                <Text style={styles.liveMeta}>
                  {sess.topic ? `${sess.topic} • ` : ''}{sess.presentCount} present • {sess.pendingCount} waiting
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Classes Overview */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Your Classes</Text>
            <Pressable onPress={() => router.push('/teacher-portal/classes')}>
              <Text style={styles.linkText}>Manage All</Text>
            </Pressable>
          </View>

          {classes.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No classes created yet</Text>
              <Text style={styles.emptySubtitle}>
                Tap Create Class above to add a subject and topic for your students.
              </Text>
            </View>
          ) : (
            classes.slice(0, 4).map((cls) => (
              <Pressable
                key={cls.id}
                onPress={() =>
                  router.push(`/teacher-portal/class-details?id=${encodeURIComponent(cls.id)}`)
                }
                style={({ pressed }) => [
                  styles.classCard,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={styles.classCardTop}>
                  <Text style={styles.className}>{cls.subjectName}</Text>
                  <View style={styles.codePill}>
                    <Text style={styles.codePillText}>
                      {cls.status === 'archived'
                        ? 'Archived'
                        : cls.attendancePercentage === null
                          ? 'New'
                          : `${cls.attendancePercentage}% avg`}
                    </Text>
                  </View>
                </View>
                <Text style={styles.classMeta}>
                  {cls.topic} • {cls.studentsCount} students • {cls.sessionsCount} sessions
                </Text>
              </Pressable>
            ))
          )}
        </View>

        {/* Recent Activity */}
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Recent Activity</Text>
          {recentActivity.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No attendance activity yet</Text>
              <Text style={styles.emptySubtitle}>
                Started and completed attendance sessions will appear here.
              </Text>
            </View>
          ) : (
            recentActivity.map((act) => (
              <Pressable
                key={act.id}
                onPress={() =>
                  router.push(`/teacher-portal/session?id=${encodeURIComponent(act.id)}`)
                }
                style={({ pressed }) => [
                  styles.activityRow,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={styles.activityLeft}>
                  <Text style={styles.activityClass}>{act.subjectName}</Text>
                  <Text style={styles.activitySub}>
                    {act.status === 'active'
                      ? 'Active attendance session'
                      : `Completed • ${act.presentCount} present, ${act.absentCount} absent`}
                  </Text>
                </View>
                <Text style={styles.activityDate}>
                  {formatPortalDate(act.timestamp) || ''}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      </ScrollView>

      {/* Create Class Modal (Subject Name + Topic only) */}
      <Modal
        visible={isCreateVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsCreateVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Create New Class</Text>
            <PortalErrorBanner message={createError} />

            <View style={styles.modalField}>
              <Text style={styles.fieldLabel}>Subject Name</Text>
              <TextInput
                value={subjectName}
                onChangeText={setSubjectName}
                placeholder="e.g. Operating Systems"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
                editable={!isCreatingClass}
              />
            </View>

            <View style={styles.modalField}>
              <Text style={styles.fieldLabel}>Topic Being Taught</Text>
              <TextInput
                value={topic}
                onChangeText={setTopic}
                placeholder="e.g. Process Scheduling & Deadlocks"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
                editable={!isCreatingClass}
              />
            </View>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setIsCreateVisible(false)}
                disabled={isCreatingClass}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleCreateClass}
                disabled={isCreatingClass}
                style={styles.modalConfirmBtn}
              >
                {isCreatingClass ? (
                  <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                ) : (
                  <Text style={styles.modalConfirmText}>Create Class</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Quick Start Attendance Modal */}
      <Modal
        visible={isStartModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsStartModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Start Attendance Session</Text>
            <PortalErrorBanner message={startError} />

            <Text style={styles.fieldLabel}>Select Class</Text>
            <ScrollView style={styles.classSelectorList}>
              {activeClassesOnly
                .filter((c) => !c.activeSession)
                .map((cls) => {
                  const selected = cls.id === selectedClassId;
                  return (
                    <Pressable
                      key={cls.id}
                      onPress={() => setSelectedClassId(cls.id)}
                      style={[
                        styles.selectorItem,
                        selected && styles.selectorItemSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.selectorTitle,
                          selected && styles.selectorTitleSelected,
                        ]}
                      >
                        {cls.subjectName}
                      </Text>
                      <Text style={styles.selectorSub}>
                        {cls.topic} • {cls.studentsCount} students
                      </Text>
                    </Pressable>
                  );
                })}
            </ScrollView>

            <Text style={styles.fieldLabel}>Code Rotation Interval</Text>
            <View style={styles.presetRow}>
              {ROTATION_PRESETS.map((secs) => {
                const active = intervalSeconds === secs;
                return (
                  <Pressable
                    key={secs}
                    onPress={() => setIntervalSeconds(secs)}
                    style={[styles.presetChip, active && styles.presetChipActive]}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        active && styles.presetChipTextActive,
                      ]}
                    >
                      {secs}s
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setIsStartModalVisible(false)}
                disabled={isStartingSession}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleStartSession}
                disabled={isStartingSession || !selectedClassId}
                style={styles.modalConfirmBtn}
              >
                {isStartingSession ? (
                  <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                ) : (
                  <Text style={styles.modalConfirmText}>Start Session</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function StatCard({ label, value, highlight = false }) {
  return (
    <View style={[styles.statCard, highlight && styles.statCardHighlight]}>
      <Text style={[styles.statValue, highlight && styles.statValueHighlight]}>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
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
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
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
  bellFallback: {
    color: COLORS.primary,
    fontSize: 13,
  },
  badgeCircle: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeCircleText: {
    color: COLORS.textOnPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  headerLogoutButton: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  pillPressed: {
    backgroundColor: COLORS.surfaceMuted,
  },
  headerLogoutText: {
    color: COLORS.primary,
    fontSize: 13.5,
    fontWeight: '600',
  },
  titleBlock: {
    gap: SPACING.xs,
  },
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
  statusPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  heading: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
  },
  headingCompact: {
    fontSize: 25,
  },
  profileCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md + 2,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  profileTextBlock: {
    flex: 1,
    gap: 2,
  },
  teacherName: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  teacherMeta: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  smallOutlineBtn: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  smallOutlineText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.primary,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm + 2,
  },
  statCard: {
    width: '48%',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    gap: 2,
  },
  statCardHighlight: {
    borderColor: COLORS.accentSoft,
    backgroundColor: '#F0F9FF',
  },
  statValue: {
    fontSize: 24,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  statValueHighlight: {
    color: COLORS.primary,
  },
  statLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: SPACING.sm + 2,
  },
  primaryActionCard: {
    flex: 1,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    padding: SPACING.md,
    gap: 3,
  },
  primaryActionPressed: {
    backgroundColor: COLORS.primaryPressed,
  },
  primaryActionTitle: {
    color: COLORS.textOnPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  primaryActionSub: {
    color: '#DBEAFE',
    fontSize: 12,
  },
  secondaryActionCard: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    gap: 3,
  },
  secondaryActionTitle: {
    color: COLORS.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryActionSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  sectionBlock: {
    gap: SPACING.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 16.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  linkText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  liveSessionCard: {
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    backgroundColor: '#F0FDF4',
    padding: SPACING.md,
    gap: 6,
  },
  cardPressed: {
    opacity: 0.85,
  },
  liveSessionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  liveTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: RADII.pill,
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  liveTagText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  liveCodeChip: {
    fontSize: 14,
    fontWeight: '800',
    color: '#166534',
    letterSpacing: 1,
  },
  liveClassName: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  liveMeta: {
    fontSize: 13,
    color: '#166534',
    fontWeight: '500',
  },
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
  className: {
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flex: 1,
  },
  codePill: {
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  codePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
    letterSpacing: 0.6,
  },
  classMeta: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  activityRow: {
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
  activityLeft: {
    flex: 1,
    gap: 2,
  },
  activityClass: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  activitySub: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
  },
  activityDate: {
    fontSize: 12,
    color: COLORS.textMuted,
  },
  emptyCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md + 2,
    gap: 4,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  emptySubtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: SPACING.lg,
    gap: SPACING.md,
    maxHeight: '85%',
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  modalField: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    fontSize: 15,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.surface,
  },
  multilineInput: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  classSelectorList: {
    maxHeight: 190,
  },
  selectorItem: {
    borderRadius: RADII.md,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 12,
    marginBottom: 8,
    gap: 2,
  },
  selectorItemSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.surfaceMuted,
  },
  selectorTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  selectorTitleSelected: {
    color: COLORS.primary,
  },
  selectorSub: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 10,
  },
  presetChip: {
    flex: 1,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    paddingVertical: 9,
    alignItems: 'center',
  },
  presetChipActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primary,
  },
  presetChipText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  presetChipTextActive: {
    color: COLORS.textOnPrimary,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  modalCancelBtn: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 13,
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  modalConfirmBtn: {
    flex: 1,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    alignItems: 'center',
  },
  modalConfirmText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
  },
});
