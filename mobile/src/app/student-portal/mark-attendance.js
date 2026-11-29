import { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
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
  useStudentPortalGuard,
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

export default function StudentMarkAttendanceScreen() {
  const router = useRouter();
  const { sessionId: querySessionId } = useLocalSearchParams();
  const initialTargetSessionId = Array.isArray(querySessionId)
    ? querySessionId[0]
    : querySessionId || '';

  const guard = useStudentPortalGuard();
  const { clearStudentSession } = useAuth();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [sessions, setSessions] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState(initialTargetSessionId);
  const [codeInput, setCodeInput] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [nowTick, setNowTick] = useState(Date.now());

  const token = guard.status === 'ready' ? guard.studentSession.token : null;
  const hasLoadedRef = useRef(false);
  const isFetchingRef = useRef(false);

  const loadActiveSessions = useCallback(
    async ({ silent = false, refreshing = false } = {}) => {
      if (!token || (silent && isFetchingRef.current)) {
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
        const data = await authService.fetchStudentActiveSessions(token);
        const list = Array.isArray(data?.sessions) ? data.sessions : [];
        setSessions(list);
        hasLoadedRef.current = true;
        setSelectedSessionId((prev) => {
          if (prev && list.some((item) => item.id === prev)) {
            return prev;
          }
          if (initialTargetSessionId && list.some((item) => item.id === initialTargetSessionId)) {
            return initialTargetSessionId;
          }
          return list[0]?.id || '';
        });
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearStudentSession();
          return;
        }
        if (!silent) {
          setErrorMessage(error?.message || 'Unable to load active sessions.');
        }
      } finally {
        isFetchingRef.current = false;
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [clearStudentSession, initialTargetSessionId, token]
  );

  useFocusEffect(
    useCallback(() => {
      loadActiveSessions();
    }, [loadActiveSessions])
  );

  useForegroundRefresh(
    () => loadActiveSessions({ silent: true }),
    Boolean(token)
  );

  useEffect(() => {
    if (!token) {
      return undefined;
    }
    const tick = setInterval(() => setNowTick(Date.now()), 1000);
    const poll = setInterval(() => loadActiveSessions({ silent: true }), 8000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [loadActiveSessions, token]);

  if (guard.status === 'loading') {
    return <PortalLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const activeSession =
    sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null;

  const computeRemaining = (expiresAt) => {
    const ms = Date.parse(expiresAt || '') - nowTick;
    return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
  };

  const handleSubmitCode = async () => {
    if (isSubmitting || !activeSession) {
      return;
    }
    if (activeSession.alreadyMarked) {
      setSubmitError('You have already marked attendance for this session.');
      return;
    }

    const cleaned = codeInput.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setSubmitError('Please enter the 6-digit code shown by your teacher.');
      return;
    }

    setSubmitError('');
    setSuccessMessage('');
    setIsSubmitting(true);

    try {
      const res = await authService.markStudentAttendance(token, activeSession.id, {
        code: cleaned,
      });
      setCodeInput('');
      setSuccessMessage(res?.message || 'Attendance marked Present!');
      sendLocalNotification({
        id: `marked-${activeSession.id}`,
        title: 'Attendance Confirmed',
        body: res?.message || `Marked present for ${activeSession.subjectName}.`,
      }).catch(() => {});
      await loadActiveSessions({ silent: true });
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        if (error?.code === 'FORBIDDEN') {
          setSubmitError(error.message);
        } else {
          await clearStudentSession();
        }
        return;
      }
      setSubmitError(error?.message || 'Unable to submit attendance code.');
      // Refresh sessions silently in case the code rotated or the session just ended.
      loadActiveSessions({ silent: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingHorizontal: horizontalPadding },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadActiveSessions({ refreshing: true })}
              tintColor={COLORS.primary}
            />
          }
        >
          <PortalSubpageHeader
            backLabel="Dashboard"
            onBack={() =>
              router.canGoBack()
                ? router.back()
                : router.replace('/student-dashboard')
            }
          />

          <View style={styles.titleBlock}>
            <Text style={styles.heading}>Mark Attendance</Text>
            <Text style={styles.subtitle}>
              Enter the live rotating 6-digit code shared by your instructor.
            </Text>
          </View>

          <PortalErrorBanner
            message={errorMessage}
            onRetry={() => loadActiveSessions()}
          />
          <PortalSuccessBanner
            message={successMessage}
            onDismiss={() => setSuccessMessage('')}
          />

          {isLoading && sessions.length === 0 ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={COLORS.primary} />
            </View>
          ) : sessions.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No active attendance sessions</Text>
              <Text style={styles.emptySubtitle}>
                Pull down to refresh when your teacher starts a live attendance session for one of your classes.
              </Text>
            </View>
          ) : (
            <>
              {sessions.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.sessionTabs}
                >
                  {sessions.map((item) => {
                    const selected = item.id === activeSession?.id;
                    return (
                      <Pressable
                        key={item.id}
                        onPress={() => {
                          setSelectedSessionId(item.id);
                          setSubmitError('');
                        }}
                        style={[styles.tabPill, selected && styles.tabPillActive]}
                      >
                        <Text
                          style={[
                            styles.tabText,
                            selected && styles.tabTextActive,
                          ]}
                        >
                          {item.subjectName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}

              {activeSession ? (
                <View style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View style={styles.cardCopy}>
                      <Text style={styles.className}>{activeSession.subjectName}</Text>
                      <Text style={styles.classMeta}>
                        {activeSession.topic} • {activeSession.teacherName}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.stateBadge,
                        activeSession.alreadyMarked
                          ? styles.badgeDone
                          : styles.badgeOpen,
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          activeSession.alreadyMarked
                            ? styles.badgeDoneText
                            : styles.badgeOpenText,
                        ]}
                      >
                        {activeSession.alreadyMarked ? 'Present ✓' : 'Live'}
                      </Text>
                    </View>
                  </View>

                  {activeSession.alreadyMarked ? (
                    <View style={styles.markedBox}>
                      <Text style={styles.markedTitle}>
                        Attendance Recorded
                      </Text>
                      <Text style={styles.markedSub}>
                        Marked Present at{' '}
                        {formatPortalDate(activeSession.markedAt, {
                          includeTime: true,
                        })}
                        .
                      </Text>
                    </View>
                  ) : (
                    <>
                      <Text style={styles.timerHint}>
                        Current code window expires in{' '}
                        {computeRemaining(activeSession.codeExpiresAt)}s
                      </Text>

                      <PortalErrorBanner message={submitError} />

                      <TextInput
                        value={codeInput}
                        onChangeText={(text) =>
                          setCodeInput(text.replace(/[^0-9]/g, '').slice(0, 6))
                        }
                        placeholder="000000"
                        placeholderTextColor={COLORS.textMuted}
                        keyboardType="number-pad"
                        maxLength={6}
                        style={styles.otpInput}
                        editable={!isSubmitting}
                      />

                      <Pressable
                        onPress={handleSubmitCode}
                        disabled={isSubmitting}
                        style={({ pressed }) => [
                          styles.submitBtn,
                          pressed && !isSubmitting && styles.submitBtnPressed,
                        ]}
                      >
                        {isSubmitting ? (
                          <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                        ) : (
                          <Text style={styles.submitText}>Submit Attendance Code</Text>
                        )}
                      </Pressable>
                    </>
                  )}
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
    gap: SPACING.md,
  },
  loadingBox: { paddingVertical: SPACING.xl, alignItems: 'center' },
  titleBlock: { gap: 4 },
  heading: { fontSize: 28, fontWeight: '700', color: COLORS.textPrimary },
  subtitle: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 20 },
  emptyCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.lg,
    gap: 4,
  },
  emptyTitle: { fontSize: 15.5, fontWeight: '700', color: COLORS.textPrimary },
  emptySubtitle: { fontSize: 13.5, color: COLORS.textSecondary, lineHeight: 19 },
  sessionTabs: { gap: 8 },
  tabPill: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  tabPillActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primary },
  tabText: { fontSize: 13, fontWeight: '700', color: COLORS.textSecondary },
  tabTextActive: { color: COLORS.textOnPrimary },
  card: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  cardCopy: { flex: 1, gap: 2 },
  className: { fontSize: 19, fontWeight: '700', color: COLORS.textPrimary },
  classMeta: { fontSize: 13.5, color: COLORS.textSecondary },
  stateBadge: { borderRadius: RADII.pill, paddingHorizontal: 10, paddingVertical: 4 },
  badgeOpen: { backgroundColor: '#EFF6FF' },
  badgeDone: { backgroundColor: '#DCFCE7' },
  badgeText: { fontSize: 12, fontWeight: '700' },
  badgeOpenText: { color: COLORS.primary },
  badgeDoneText: { color: '#15803D' },
  markedBox: {
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
    padding: SPACING.md,
    gap: 4,
  },
  markedTitle: { fontSize: 15, fontWeight: '700', color: '#166534' },
  markedSub: { fontSize: 13.5, color: '#15803D' },
  timerHint: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary },
  otpInput: {
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.background,
    paddingVertical: 16,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 8,
    textAlign: 'center',
    color: COLORS.primary,
  },
  submitBtn: {
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    paddingVertical: 15,
    alignItems: 'center',
  },
  submitBtnPressed: { backgroundColor: COLORS.primaryPressed },
  submitText: { color: COLORS.textOnPrimary, fontSize: 15.5, fontWeight: '700' },
});
