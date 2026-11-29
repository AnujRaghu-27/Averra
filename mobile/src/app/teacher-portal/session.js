import { useCallback, useEffect, useRef, useState } from 'react';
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
import { sendLocalNotification } from '../../services/notificationService';

const ROSTER_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'present', label: 'Present' },
  { key: 'absent', label: 'Absent / Waiting' },
];

export default function TeacherSessionScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const sessionId = Array.isArray(id) ? id[0] : id;

  const guard = useTeacherPortalGuard();
  const { clearLocalSession } = useAuth();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [sessionData, setSessionData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [rosterFilter, setRosterFilter] = useState('all');
  const [countdownSeconds, setCountdownSeconds] = useState(0);
  const [isActionBusy, setIsActionBusy] = useState(false);

  // Correction Modal
  const [editingStudent, setEditingStudent] = useState(null);
  const [correctionStatus, setCorrectionStatus] = useState('present');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionError, setCorrectionError] = useState('');
  const [isSavingCorrection, setIsSavingCorrection] = useState(false);

  const token = guard.status === 'ready' ? guard.teacherSession.token : null;
  const liveSession = sessionData?.session || null;
  const isLive = liveSession?.status === 'active';
  const hasLoadedRef = useRef(false);
  const isFetchingRef = useRef(false);
  const expiredPollMarkerRef = useRef('');

  const loadSession = useCallback(
    async ({ silent = false, refreshing = false } = {}) => {
      if (!token || !sessionId || (silent && isFetchingRef.current)) {
        if (!silent) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
        return;
      }

      isFetchingRef.current = true;
      if (refreshing) {
        setIsRefreshing(true);
      } else if (!silent && !hasLoadedRef.current) {
        setIsLoading(true);
      }

      try {
        setErrorMessage('');
        const data = await authService.fetchTeacherSessionDetails(token, sessionId);
        setSessionData(data || null);
        hasLoadedRef.current = true;
        if (data?.session?.codeExpiresAt && data?.session?.status === 'active') {
          const ms = Date.parse(data.session.codeExpiresAt) - Date.now();
          setCountdownSeconds(Math.max(0, Math.ceil(ms / 1000)));
        } else {
          setCountdownSeconds(0);
        }
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearLocalSession();
          return;
        }
        if (!silent) {
          setErrorMessage(error?.message || 'Unable to load attendance session.');
        }
      } finally {
        isFetchingRef.current = false;
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [clearLocalSession, sessionId, token]
  );

  useFocusEffect(
    useCallback(() => {
      loadSession();
    }, [loadSession])
  );

  useForegroundRefresh(() => loadSession({ silent: true }), Boolean(token && sessionId));

  // Real-time countdown synced with backend codeExpiresAt + single poll on expiry boundary + 5s refresh.
  useEffect(() => {
    if (!isLive || !liveSession?.codeExpiresAt) {
      return undefined;
    }

    const expiryKey = liveSession.codeExpiresAt;
    const tickTimer = setInterval(() => {
      const remaining = Math.max(
        0,
        Math.ceil((Date.parse(expiryKey) - Date.now()) / 1000)
      );
      setCountdownSeconds(remaining);
      if (remaining <= 0 && expiredPollMarkerRef.current !== expiryKey) {
        expiredPollMarkerRef.current = expiryKey;
        loadSession({ silent: true });
      }
    }, 1000);

    const pollTimer = setInterval(() => {
      loadSession({ silent: true });
    }, 5000);

    return () => {
      clearInterval(tickTimer);
      clearInterval(pollTimer);
    };
  }, [isLive, liveSession?.codeExpiresAt, loadSession]);

  if (guard.status === 'loading') {
    return <PortalLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const roster = Array.isArray(sessionData?.roster) ? sessionData.roster : [];
  const filteredRoster = roster.filter((item) => {
    if (rosterFilter === 'present') {
      return item.status === 'present';
    }
    if (rosterFilter === 'absent') {
      return item.status !== 'present';
    }
    return true;
  });

  const handleManualRotate = async () => {
    if (isActionBusy || !liveSession) {
      return;
    }
    setIsActionBusy(true);
    try {
      const updated = await authService.rotateTeacherSessionCode(token, liveSession.id);
      setSessionData(updated);
      setCountdownSeconds(updated?.session?.remainingSeconds || 30);
      setInfoMessage('New attendance code generated.');
    } catch (error) {
      setErrorMessage(error?.message || 'Unable to rotate attendance code.');
    } finally {
      setIsActionBusy(false);
    }
  };

  const confirmEndSession = () => {
    if (isActionBusy || !liveSession) {
      return;
    }
    Alert.alert(
      'End Attendance Session',
      'Students who have not marked attendance will be recorded as Absent. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End Session',
          style: 'destructive',
          onPress: async () => {
            setIsActionBusy(true);
            try {
              const ended = await authService.endTeacherAttendanceSession(
                token,
                liveSession.id
              );
              setSessionData(ended);
              setCountdownSeconds(0);
              setInfoMessage('Attendance session closed and finalized.');
              sendLocalNotification({
                id: `ended-${liveSession.id}`,
                title: 'Attendance Session Ended',
                body: `${ended.session.subjectName}: ${ended.session.presentCount} present, ${ended.session.absentCount} absent.`,
              }).catch(() => {});
            } catch (error) {
              setErrorMessage(error?.message || 'Unable to end session.');
            } finally {
              setIsActionBusy(false);
            }
          },
        },
      ]
    );
  };

  const openCorrectionModal = (entry) => {
    setEditingStudent(entry);
    setCorrectionStatus(entry.status === 'present' ? 'absent' : 'present');
    setCorrectionReason('');
    setCorrectionError('');
  };

  const handleSaveCorrection = async () => {
    if (isSavingCorrection || !editingStudent || !liveSession) {
      return;
    }
    if (correctionReason.trim().length < 3) {
      setCorrectionError('Please provide an audit reason (at least 3 characters).');
      return;
    }

    setCorrectionError('');
    setIsSavingCorrection(true);
    try {
      const updated = await authService.correctTeacherAttendanceRecord(
        token,
        liveSession.id,
        editingStudent.studentAccountId,
        {
          status: correctionStatus,
          reason: correctionReason.trim(),
        }
      );
      setSessionData(updated);
      setEditingStudent(null);
      setInfoMessage(`Updated ${editingStudent.name} to ${correctionStatus.toUpperCase()}.`);
    } catch (error) {
      setCorrectionError(error?.message || 'Unable to save correction.');
    } finally {
      setIsSavingCorrection(false);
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
            onRefresh={() => loadSession({ refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
      >
        <PortalSubpageHeader
          backLabel="Back"
          onBack={() =>
            router.canGoBack()
              ? router.back()
              : router.replace('/teacher-dashboard')
          }
        />

        <PortalErrorBanner message={errorMessage} onRetry={() => loadSession()} />
        <PortalSuccessBanner
          message={infoMessage}
          onDismiss={() => setInfoMessage('')}
        />

        {isLoading && !liveSession ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        ) : liveSession ? (
          <>
            <View style={styles.headerBlock}>
              <View
                style={[
                  styles.statusBadge,
                  isLive ? styles.statusLive : styles.statusEnded,
                ]}
              >
                <Text
                  style={[
                    styles.statusBadgeText,
                    isLive ? styles.statusLiveText : styles.statusEndedText,
                  ]}
                >
                  {isLive ? 'LIVE SESSION' : 'ENDED SESSION'}
                </Text>
              </View>
              <Text style={styles.heading}>{liveSession.subjectName}</Text>
              <Text style={styles.subtitle}>
                {liveSession.topic ? `${liveSession.topic} • ` : ''}Started{' '}
                {formatPortalDate(liveSession.startedAt, { includeTime: true })}
              </Text>
            </View>

            {isLive ? (
              <View style={styles.codeHeroCard}>
                <Text style={styles.codeLabel}>Current Attendance Code</Text>
                <Text style={styles.codeDigits}>{liveSession.currentCode}</Text>
                <Text style={styles.countdownText}>
                  Rotates in {countdownSeconds}s (every {liveSession.rotationIntervalSeconds}s)
                </Text>

                <View style={styles.liveButtonsRow}>
                  <Pressable
                    onPress={handleManualRotate}
                    disabled={isActionBusy}
                    style={styles.rotateBtn}
                  >
                    <Text style={styles.rotateBtnText}>Rotate Code Now</Text>
                  </Pressable>

                  <Pressable
                    onPress={confirmEndSession}
                    disabled={isActionBusy}
                    style={styles.endBtn}
                  >
                    <Text style={styles.endBtnText}>End Session</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Attendance Tally */}
            <View style={styles.tallyRow}>
              <TallyCard label="Present" value={liveSession.presentCount} tone="green" />
              <TallyCard
                label={isLive ? 'Waiting' : 'Absent'}
                value={isLive ? liveSession.pendingCount : liveSession.absentCount}
                tone="red"
              />
              <TallyCard
                label="Rate"
                value={
                  liveSession.attendancePercentage === null
                    ? '0%'
                    : `${liveSession.attendancePercentage}%`
                }
                tone="blue"
              />
            </View>

            {/* Filter Pills */}
            <View style={styles.filterRow}>
              {ROSTER_FILTERS.map((item) => {
                const active = rosterFilter === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => setRosterFilter(item.key)}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                  >
                    <Text
                      style={[
                        styles.filterText,
                        active && styles.filterTextActive,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Roster List */}
            {filteredRoster.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No students match this filter</Text>
                <Text style={styles.emptySubtitle}>
                  Enrolled students who mark attendance appear here live.
                </Text>
              </View>
            ) : (
              filteredRoster.map((entry) => {
                const isPresent = entry.status === 'present';
                const isPending = entry.status === 'pending';
                return (
                  <View key={entry.studentAccountId} style={styles.studentCard}>
                    <View style={styles.studentTop}>
                      <View style={styles.studentCopy}>
                        <Text style={styles.studentName}>{entry.name}</Text>
                        <Text style={styles.studentId}>{entry.studentId}</Text>
                      </View>
                      <View
                        style={[
                          styles.markBadge,
                          isPresent
                            ? styles.markPresent
                            : isPending
                              ? styles.markPending
                              : styles.markAbsent,
                        ]}
                      >
                        <Text
                          style={[
                            styles.markBadgeText,
                            isPresent
                              ? styles.markPresentText
                              : isPending
                                ? styles.markPendingText
                                : styles.markAbsentText,
                          ]}
                        >
                          {isPresent ? 'Present' : isPending ? 'Waiting' : 'Absent'}
                        </Text>
                      </View>
                    </View>

                    {entry.markedAt ? (
                      <Text style={styles.metaLine}>
                        Marked {formatPortalDate(entry.markedAt, { includeTime: true })}
                      </Text>
                    ) : null}

                    {entry.correctionNote ? (
                      <Text style={styles.auditLine}>
                        Corrected by {entry.correctedByName || 'Teacher'} • "{entry.correctionNote}"
                      </Text>
                    ) : null}

                    <Pressable
                      onPress={() => openCorrectionModal(entry)}
                      style={styles.correctLinkBtn}
                    >
                      <Text style={styles.correctLinkText}>Correct Record</Text>
                    </Pressable>
                  </View>
                );
              })
            )}
          </>
        ) : null}
      </ScrollView>

      {/* Audit Correction Modal */}
      <Modal
        visible={Boolean(editingStudent)}
        transparent
        animationType="slide"
        onRequestClose={() => setEditingStudent(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Correct Attendance ({editingStudent?.name})
            </Text>
            <PortalErrorBanner message={correctionError} />

            <View style={styles.presetRow}>
              {['present', 'absent'].map((st) => {
                const active = correctionStatus === st;
                return (
                  <Pressable
                    key={st}
                    onPress={() => setCorrectionStatus(st)}
                    style={[styles.presetChip, active && styles.presetChipActive]}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        active && styles.presetTextActive,
                      ]}
                    >
                      {st === 'present' ? 'Mark Present' : 'Mark Absent'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              value={correctionReason}
              onChangeText={setCorrectionReason}
              placeholder="Audit reason (required, e.g. Medical leave verified)"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
              editable={!isSavingCorrection}
            />

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setEditingStudent(null)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveCorrection}
                disabled={isSavingCorrection}
                style={styles.submitBtn}
              >
                {isSavingCorrection ? (
                  <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                ) : (
                  <Text style={styles.submitText}>Save Audit Change</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function TallyCard({ label, value, tone }) {
  return (
    <View style={styles.tallyCard}>
      <Text
        style={[
          styles.tallyVal,
          tone === 'green' && { color: '#15803D' },
          tone === 'red' && { color: '#B91C1C' },
          tone === 'blue' && { color: COLORS.primary },
        ]}
      >
        {value}
      </Text>
      <Text style={styles.tallyLbl}>{label}</Text>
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
  headerBlock: { gap: 4 },
  statusBadge: {
    alignSelf: 'flex-start',
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusLive: { backgroundColor: '#DCFCE7' },
  statusEnded: { backgroundColor: '#F1F5F9' },
  statusBadgeText: { fontSize: 11.5, fontWeight: '800' },
  statusLiveText: { color: '#15803D' },
  statusEndedText: { color: COLORS.textSecondary },
  heading: { fontSize: 26, fontWeight: '700', color: COLORS.textPrimary },
  subtitle: { fontSize: 13.5, color: COLORS.textSecondary },
  codeHeroCard: {
    borderRadius: RADII.xl,
    backgroundColor: COLORS.primary,
    padding: SPACING.lg,
    alignItems: 'center',
    gap: 8,
  },
  codeLabel: {
    color: '#DBEAFE',
    fontSize: 12.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  codeDigits: {
    color: '#FFFFFF',
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: 6,
  },
  countdownText: {
    color: '#E0E7FF',
    fontSize: 13.5,
    fontWeight: '600',
  },
  liveButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 6,
  },
  rotateBtn: {
    flex: 1,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingVertical: 11,
    alignItems: 'center',
  },
  rotateBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
  endBtn: {
    flex: 1,
    borderRadius: RADII.md,
    backgroundColor: '#DC2626',
    paddingVertical: 11,
    alignItems: 'center',
  },
  endBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
  tallyRow: { flexDirection: 'row', gap: 10 },
  tallyCard: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingVertical: 12,
    alignItems: 'center',
  },
  tallyVal: { fontSize: 21, fontWeight: '700' },
  tallyLbl: { fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' },
  filterRow: { flexDirection: 'row', gap: 8 },
  filterPill: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterPillActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary },
  filterTextActive: { color: COLORS.textOnPrimary },
  emptyCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    gap: 4,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: '700', color: COLORS.textPrimary },
  emptySubtitle: { fontSize: 13, color: COLORS.textSecondary },
  studentCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    gap: 6,
  },
  studentTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  studentCopy: { flex: 1 },
  studentName: { fontSize: 15, fontWeight: '700', color: COLORS.textPrimary },
  studentId: { fontSize: 12.5, color: COLORS.textSecondary },
  markBadge: {
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  markPresent: { backgroundColor: '#DCFCE7' },
  markAbsent: { backgroundColor: '#FEE2E2' },
  markPending: { backgroundColor: '#FEF9C3' },
  markBadgeText: { fontSize: 12, fontWeight: '700' },
  markPresentText: { color: '#15803D' },
  markAbsentText: { color: '#B91C1C' },
  markPendingText: { color: '#A16207' },
  metaLine: { fontSize: 12, color: COLORS.textMuted },
  auditLine: {
    fontSize: 12.5,
    color: COLORS.primary,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  correctLinkBtn: { alignSelf: 'flex-start', paddingTop: 2 },
  correctLinkText: { fontSize: 12.5, fontWeight: '700', color: COLORS.primary },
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
  modalTitle: { fontSize: 18, fontWeight: '700', color: COLORS.textPrimary },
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
  presetText: { fontSize: 13.5, fontWeight: '700', color: COLORS.textSecondary },
  presetTextActive: { color: COLORS.textOnPrimary },
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    fontSize: 14.5,
    color: COLORS.textPrimary,
  },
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
