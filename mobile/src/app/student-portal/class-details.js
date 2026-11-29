import { useCallback, useRef, useState } from 'react';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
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
import {
  PortalLoadingView,
  PortalSubpageHeader,
  formatPortalDate,
  useStudentPortalGuard,
} from '../../components/PortalLayout';
import { PortalErrorBanner } from '../../components/PortalStatusBanner';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { useForegroundRefresh } from '../../hooks/useForegroundRefresh';
import { authService } from '../../services/authService';

export default function StudentClassDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const classId = Array.isArray(id) ? id[0] : id;

  const guard = useStudentPortalGuard();
  const { clearStudentSession } = useAuth();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [details, setDetails] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const token = guard.status === 'ready' ? guard.studentSession.token : null;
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
        const data = await authService.fetchStudentClassDetails(token, classId);
        setDetails(data || null);
        hasLoadedRef.current = true;
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearStudentSession();
          return;
        }
        setErrorMessage(error?.message || 'Unable to load class details.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [classId, clearStudentSession, token]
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
  const activeSession = details?.activeSession || null;
  const history = Array.isArray(details?.attendanceHistory)
    ? details.attendanceHistory
    : [];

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
              : router.replace('/student-portal/classes')
          }
        />

        <PortalErrorBanner message={errorMessage} onRetry={() => loadDetails()} />

        {isLoading && !classItem ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        ) : classItem ? (
          <>
            <View style={styles.card}>
              <Text style={styles.heading}>{classItem.subjectName}</Text>
              <Text style={styles.topicText}>Topic: {classItem.topic}</Text>

              <View style={styles.metaBox}>
                <Text style={styles.metaText}>
                  Instructor: {classItem.teacherName} ({classItem.teacherEmail})
                </Text>
              </View>

              <View style={styles.metricsRow}>
                <Metric
                  label="Attendance"
                  value={
                    classItem.attendance?.percentage === null
                      ? 'N/A'
                      : `${classItem.attendance.percentage}%`
                  }
                />
                <Metric
                  label="Attended"
                  value={`${classItem.attendance?.attended ?? 0}/${classItem.attendance?.total ?? 0}`}
                />
                <Metric
                  label="Absent"
                  value={classItem.attendance?.absent ?? 0}
                />
              </View>

              {activeSession ? (
                <Pressable
                  onPress={() =>
                    router.push(
                      `/student-portal/mark-attendance?sessionId=${encodeURIComponent(activeSession.id)}`
                    )
                  }
                  style={styles.liveCtaBtn}
                >
                  <Text style={styles.liveCtaText}>
                    {activeSession.alreadyMarked
                      ? 'Active Session • Marked Present'
                      : 'Open Session & Enter Code'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                Class Attendance History ({history.length})
              </Text>
              {history.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>No sessions recorded yet</Text>
                  <Text style={styles.emptySubtitle}>
                    Your attendance records for this class will appear here.
                  </Text>
                </View>
              ) : (
                history.map((item) => {
                  const present = item.status === 'present';
                  return (
                    <View key={item.id} style={styles.historyCard}>
                      <View style={styles.historyCopy}>
                        <Text style={styles.historyDate}>
                          {formatPortalDate(item.markedAt || item.sessionStartedAt, {
                            includeTime: true,
                          })}
                        </Text>
                        {item.correctionNote ? (
                          <Text style={styles.auditText}>
                            Corrected by {item.correctedByName || 'Teacher'}: "{item.correctionNote}"
                          </Text>
                        ) : null}
                      </View>
                      <View
                        style={[
                          styles.badge,
                          present ? styles.badgePresent : styles.badgeAbsent,
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            present ? styles.badgePresentText : styles.badgeAbsentText,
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
          </>
        ) : null}
      </ScrollView>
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
  heading: { fontSize: 24, fontWeight: '700', color: COLORS.textPrimary },
  topicText: { fontSize: 14.5, fontWeight: '600', color: COLORS.textSecondary },
  metaBox: {
    borderRadius: RADII.md,
    backgroundColor: COLORS.background,
    padding: SPACING.sm + 4,
    gap: 4,
  },
  metaText: { fontSize: 13, color: COLORS.textSecondary, fontWeight: '500' },
  metricsRow: { flexDirection: 'row', gap: 10 },
  metricBox: {
    flex: 1,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 10,
    alignItems: 'center',
  },
  metricVal: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  metricLbl: { fontSize: 11.5, color: COLORS.textSecondary, fontWeight: '600' },
  liveCtaBtn: {
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    alignItems: 'center',
  },
  liveCtaText: { color: COLORS.textOnPrimary, fontSize: 14.5, fontWeight: '700' },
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
  emptySubtitle: { fontSize: 13, color: COLORS.textSecondary },
  historyCard: {
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  historyCopy: { flex: 1, gap: 2 },
  historyDate: { fontSize: 13.5, fontWeight: '600', color: COLORS.textPrimary },
  auditText: { fontSize: 12, color: COLORS.primary },
  badge: { borderRadius: RADII.pill, paddingHorizontal: 10, paddingVertical: 4 },
  badgePresent: { backgroundColor: '#DCFCE7' },
  badgeAbsent: { backgroundColor: '#FEE2E2' },
  badgeText: { fontSize: 12, fontWeight: '700' },
  badgePresentText: { color: '#15803D' },
  badgeAbsentText: { color: '#B91C1C' },
});
