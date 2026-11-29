import { useCallback, useRef, useState } from 'react';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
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
import {
  PortalLoadingView,
  PortalSubpageHeader,
  formatPortalDate,
  useTeacherPortalGuard,
} from '../../components/PortalLayout';
import {
  PortalErrorBanner,
  PortalSuccessBanner,
} from '../../components/PortalStatusBanner';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { useForegroundRefresh } from '../../hooks/useForegroundRefresh';
import { authService } from '../../services/authService';

const INTERVAL_OPTIONS = [15, 30, 60];

export default function TeacherClassDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const classId = Array.isArray(id) ? id[0] : id;

  const guard = useTeacherPortalGuard();
  const { clearLocalSession } = useAuth();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [details, setDetails] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  // Edit Class modal (Subject Name + Topic only)
  const [isEditVisible, setIsEditVisible] = useState(false);
  const [editSubjectName, setEditSubjectName] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [editError, setEditError] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Start Session modal
  const [isStartVisible, setIsStartVisible] = useState(false);
  const [rotationSeconds, setRotationSeconds] = useState(30);
  const [isStartingSession, setIsStartingSession] = useState(false);

  const [isMutating, setIsMutating] = useState(false);

  const token = guard.status === 'ready' ? guard.teacherSession.token : null;
  const hasLoadedRef = useRef(false);

  const loadDetails = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!token || !classId) {
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      if (refreshing) {
        setIsRefreshing(true);
      } else if (!hasLoadedRef.current) {
        setIsLoading(true);
      }

      try {
        setErrorMessage('');
        const data = await authService.fetchTeacherClassDetails(token, classId);
        setDetails(data || null);
        hasLoadedRef.current = true;
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearLocalSession();
          return;
        }
        setErrorMessage(error?.message || 'Unable to load class details.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [classId, clearLocalSession, token]
  );

  useFocusEffect(
    useCallback(() => {
      loadDetails();
    }, [loadDetails])
  );

  useForegroundRefresh(() => loadDetails({ refreshing: true }), Boolean(token && classId));

  if (guard.status === 'loading') {
    return <PortalLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const classItem = details?.class || null;
  const students = Array.isArray(details?.students) ? details.students : [];
  const activeSession = details?.activeSession || null;
  const sessions = Array.isArray(details?.sessions) ? details.sessions : [];

  const openEditModal = () => {
    if (!classItem) {
      return;
    }
    setEditSubjectName(classItem.subjectName || '');
    setEditTopic(classItem.topic || '');
    setEditError('');
    setIsEditVisible(true);
  };

  const handleSaveEdit = async () => {
    if (isSavingEdit || !classItem) {
      return;
    }
    if (editSubjectName.trim().length < 2) {
      setEditError('Subject name must be at least 2 characters.');
      return;
    }
    if (editTopic.trim().length < 2) {
      setEditError('Topic being taught is required.');
      return;
    }

    setEditError('');
    setIsSavingEdit(true);
    try {
      await authService.updateTeacherClass(token, classItem.id, {
        subjectName: editSubjectName.trim(),
        topic: editTopic.trim(),
      });
      setIsEditVisible(false);
      setInfoMessage('Class details updated.');
      await loadDetails({ refreshing: true });
    } catch (error) {
      setEditError(error?.message || 'Unable to update class.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleToggleArchive = () => {
    if (!classItem || isMutating) {
      return;
    }
    const nextStatus = classItem.status === 'archived' ? 'active' : 'archived';
    const actionLabel = nextStatus === 'archived' ? 'Archive' : 'Restore';

    Alert.alert(
      `${actionLabel} Class`,
      nextStatus === 'archived'
        ? 'Archived classes cannot start new attendance sessions.'
        : 'Restore this class so it is visible to all students again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: actionLabel,
          onPress: async () => {
            setIsMutating(true);
            try {
              await authService.updateTeacherClass(token, classItem.id, {
                status: nextStatus,
              });
              setInfoMessage(
                nextStatus === 'archived' ? 'Class archived.' : 'Class restored.'
              );
              await loadDetails({ refreshing: true });
            } catch (error) {
              setErrorMessage(
                error?.message || `Unable to ${actionLabel.toLowerCase()} class.`
              );
            } finally {
              setIsMutating(false);
            }
          },
        },
      ]
    );
  };

  const handleDeleteClass = () => {
    if (!classItem || isMutating) {
      return;
    }
    Alert.alert(
      'Delete Class Permanently',
      `Delete "${classItem.subjectName}" and all of its attendance history? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setIsMutating(true);
            try {
              await authService.deleteTeacherClass(token, classItem.id);
              router.replace('/teacher-portal/classes');
            } catch (error) {
              setErrorMessage(error?.message || 'Unable to delete class.');
            } finally {
              setIsMutating(false);
            }
          },
        },
      ]
    );
  };

  const handleStartSession = async () => {
    if (!classItem || isStartingSession) {
      return;
    }
    setIsStartingSession(true);
    try {
      const started = await authService.startTeacherAttendanceSession(
        token,
        classItem.id,
        { rotationIntervalSeconds: rotationSeconds }
      );
      setIsStartVisible(false);
      if (started?.session?.id) {
        router.push(
          `/teacher-portal/session?id=${encodeURIComponent(started.session.id)}`
        );
      } else {
        await loadDetails({ refreshing: true });
      }
    } catch (error) {
      setIsStartVisible(false);
      setErrorMessage(error?.message || 'Unable to start attendance session.');
    } finally {
      setIsStartingSession(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadDetails({ refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
      >
        <PortalSubpageHeader
          backLabel="Classes"
          onBack={() =>
            router.canGoBack()
              ? router.back()
              : router.replace('/teacher-portal/classes')
          }
        />

        <PortalErrorBanner message={errorMessage} onRetry={() => loadDetails()} />
        <PortalSuccessBanner
          message={infoMessage}
          onDismiss={() => setInfoMessage('')}
        />

        {isLoading && !classItem ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        ) : classItem ? (
          <>
            {/* Class Overview Card */}
            <View style={styles.card}>
              <View style={styles.cardTopRow}>
                <View style={styles.classTitleGroup}>
                  <Text style={styles.heading}>{classItem.subjectName}</Text>
                  <Text style={styles.topicText}>Topic: {classItem.topic}</Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    classItem.status === 'archived' && styles.archivedBadge,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      classItem.status === 'archived' && styles.archivedText,
                    ]}
                  >
                    {classItem.status === 'archived' ? 'Archived' : 'Active'}
                  </Text>
                </View>
              </View>

              <View style={styles.metricsRow}>
                <Metric label="Students" value={classItem.studentsCount} />
                <Metric label="Sessions" value={classItem.sessionsCount} />
                <Metric
                  label="Avg Attendance"
                  value={
                    classItem.attendancePercentage === null
                      ? 'N/A'
                      : `${classItem.attendancePercentage}%`
                  }
                />
              </View>

              {activeSession ? (
                <Pressable
                  onPress={() =>
                    router.push(
                      `/teacher-portal/session?id=${encodeURIComponent(activeSession.id)}`
                    )
                  }
                  style={styles.liveCtaBtn}
                >
                  <Text style={styles.liveCtaText}>
                    Open Live Session (Code: {activeSession.currentCode})
                  </Text>
                </Pressable>
              ) : classItem.status === 'active' ? (
                <Pressable
                  onPress={() => setIsStartVisible(true)}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    pressed && styles.primaryBtnPressed,
                  ]}
                >
                  <Text style={styles.primaryBtnText}>Start Attendance Session</Text>
                </Pressable>
              ) : null}

              <View style={styles.secondaryActionRow}>
                <Pressable
                  onPress={() =>
                    router.push(
                      `/teacher-portal/reports?classId=${encodeURIComponent(classItem.id)}`
                    )
                  }
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>Reports & Analytics</Text>
                </Pressable>
                <Pressable onPress={openEditModal} style={styles.secondaryBtn}>
                  <Text style={styles.secondaryBtnText}>Edit Class</Text>
                </Pressable>
              </View>

              <View style={styles.secondaryActionRow}>
                <Pressable
                  onPress={handleToggleArchive}
                  disabled={isMutating}
                  style={styles.outlineBtn}
                >
                  <Text style={styles.outlineBtnText}>
                    {classItem.status === 'archived' ? 'Restore Class' : 'Archive Class'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={handleDeleteClass}
                  disabled={isMutating}
                  style={styles.dangerOutlineBtn}
                >
                  <Text style={styles.dangerText}>Delete Class</Text>
                </Pressable>
              </View>
            </View>

            {/* Institution Students & Class Attendance */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                Students ({students.length})
              </Text>
              {students.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>No active students yet</Text>
                  <Text style={styles.emptySubtitle}>
                    Active student accounts in Averra automatically have access to this class.
                  </Text>
                </View>
              ) : (
                students.map((stu) => (
                  <View key={stu.id} style={styles.studentRow}>
                    <View style={styles.studentInfo}>
                      <Text style={styles.studentName}>{stu.name}</Text>
                      <Text style={styles.studentMeta}>
                        {stu.studentId} •{' '}
                        {stu.attendancePercentage === null
                          ? 'No sessions yet'
                          : `${stu.attendancePercentage}% (${stu.attended}/${stu.totalSessions})`}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>

            {/* Sessions History */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                Attendance Sessions ({sessions.length})
              </Text>
              {sessions.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>No sessions held yet</Text>
                  <Text style={styles.emptySubtitle}>
                    Start an attendance session above to generate a live rotating code.
                  </Text>
                </View>
              ) : (
                sessions.map((sess) => (
                  <Pressable
                    key={sess.id}
                    onPress={() =>
                      router.push(
                        `/teacher-portal/session?id=${encodeURIComponent(sess.id)}`
                      )
                    }
                    style={({ pressed }) => [
                      styles.sessionRow,
                      pressed && styles.pressedCard,
                    ]}
                  >
                    <View style={styles.sessionLeft}>
                      <Text style={styles.sessionDate}>
                        {formatPortalDate(sess.startedAt, { includeTime: true }) ||
                          'Session'}
                      </Text>
                      <Text style={styles.sessionMeta}>
                        {sess.status === 'active'
                          ? `Live • Code ${sess.currentCode} • ${sess.presentCount} present`
                          : `${sess.presentCount} present • ${sess.absentCount} absent`}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.sessionPill,
                        sess.status === 'active' && styles.sessionPillLive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.sessionPillText,
                          sess.status === 'active' && styles.sessionPillLiveText,
                        ]}
                      >
                        {sess.status === 'active'
                          ? 'LIVE'
                          : sess.attendancePercentage === null
                            ? 'Ended'
                            : `${sess.attendancePercentage}%`}
                      </Text>
                    </View>
                  </Pressable>
                ))
              )}
            </View>
          </>
        ) : null}
      </ScrollView>

      {/* Edit Class Modal */}
      <Modal
        visible={isEditVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsEditVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit Class</Text>
            <PortalErrorBanner message={editError} />
            <Text style={styles.fieldLabel}>Subject Name</Text>
            <TextInput
              value={editSubjectName}
              onChangeText={setEditSubjectName}
              placeholder="Subject Name"
              style={styles.input}
            />
            <Text style={styles.fieldLabel}>Topic Being Taught</Text>
            <TextInput
              value={editTopic}
              onChangeText={setEditTopic}
              placeholder="Topic being taught"
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setIsEditVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveEdit}
                disabled={isSavingEdit}
                style={styles.submitBtn}
              >
                {isSavingEdit ? (
                  <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                ) : (
                  <Text style={styles.submitText}>Save</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Start Session Interval Modal */}
      <Modal
        visible={isStartVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsStartVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Start Attendance Session</Text>
            <Text style={styles.emptySubtitle}>
              Choose how often the attendance OTP code rotates automatically:
            </Text>
            <View style={styles.presetRow}>
              {INTERVAL_OPTIONS.map((secs) => {
                const active = rotationSeconds === secs;
                return (
                  <Pressable
                    key={secs}
                    onPress={() => setRotationSeconds(secs)}
                    style={[styles.presetChip, active && styles.presetChipActive]}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        active && styles.presetTextActive,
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
                onPress={() => setIsStartVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleStartSession}
                disabled={isStartingSession}
                style={styles.submitBtn}
              >
                {isStartingSession ? (
                  <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                ) : (
                  <Text style={styles.submitText}>Start Now</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Metric({ label, value }) {
  return (
    <View style={styles.metricBox}>
      <Text style={styles.metricVal}>{value}</Text>
      <Text style={styles.metricLbl}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
    gap: SPACING.md,
  },
  loadingBox: { paddingVertical: SPACING.xl, alignItems: 'center' },
  card: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  classTitleGroup: { flex: 1, gap: 4 },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  topicText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  statusBadge: {
    borderRadius: RADII.pill,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  archivedBadge: {
    backgroundColor: '#F1F5F9',
  },
  statusText: { fontSize: 12, fontWeight: '700', color: '#15803D' },
  archivedText: { color: COLORS.textSecondary },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  metricBox: {
    flex: 1,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 10,
    alignItems: 'center',
  },
  metricVal: { fontSize: 18, fontWeight: '700', color: COLORS.textPrimary },
  metricLbl: { fontSize: 11.5, color: COLORS.textSecondary, fontWeight: '600' },
  primaryBtn: {
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnPressed: { backgroundColor: COLORS.primaryPressed },
  primaryBtnText: {
    color: COLORS.textOnPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  liveCtaBtn: {
    borderRadius: RADII.lg,
    backgroundColor: '#16A34A',
    paddingVertical: 14,
    alignItems: 'center',
  },
  liveCtaText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  secondaryActionRow: { flexDirection: 'row', gap: 10 },
  secondaryBtn: {
    flex: 1,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryBtnText: { fontSize: 13.5, fontWeight: '700', color: COLORS.primary },
  outlineBtn: {
    flex: 1,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 10,
    alignItems: 'center',
  },
  outlineBtnText: { fontSize: 13.5, fontWeight: '600', color: COLORS.textPrimary },
  dangerOutlineBtn: {
    flex: 1,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    paddingVertical: 10,
    alignItems: 'center',
  },
  dangerText: { fontSize: 13.5, fontWeight: '700', color: '#B91C1C' },
  section: { gap: SPACING.sm },
  sectionTitle: { fontSize: 16.5, fontWeight: '700', color: COLORS.textPrimary },
  emptyCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    gap: 4,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: '700', color: COLORS.textPrimary },
  emptySubtitle: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 18 },
  studentRow: {
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
  },
  studentInfo: { gap: 2 },
  studentName: { fontSize: 14.5, fontWeight: '700', color: COLORS.textPrimary },
  studentMeta: { fontSize: 12.5, color: COLORS.textSecondary },
  sessionRow: {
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
  pressedCard: { opacity: 0.85 },
  sessionLeft: { flex: 1, gap: 2 },
  sessionDate: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  sessionMeta: { fontSize: 12.5, color: COLORS.textSecondary },
  sessionPill: {
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  sessionPillLive: { backgroundColor: '#16A34A' },
  sessionPillText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  sessionPillLiveText: { color: '#FFFFFF' },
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
  },
  modalTitle: { fontSize: 18.5, fontWeight: '700', color: COLORS.textPrimary },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary },
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  presetRow: { flexDirection: 'row', gap: 10 },
  presetChip: {
    flex: 1,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    paddingVertical: 10,
    alignItems: 'center',
  },
  presetChipActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primary },
  presetText: { fontSize: 14, fontWeight: '700', color: COLORS.textSecondary },
  presetTextActive: { color: COLORS.textOnPrimary },
  modalActions: { flexDirection: 'row', gap: 10 },
  cancelBtn: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelText: { fontSize: 14.5, fontWeight: '600', color: COLORS.textSecondary },
  submitBtn: {
    flex: 1,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    alignItems: 'center',
  },
  submitText: { fontSize: 14.5, fontWeight: '700', color: COLORS.textOnPrimary },
});
