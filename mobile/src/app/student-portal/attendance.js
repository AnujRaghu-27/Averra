import { useCallback, useState } from 'react';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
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

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'present', label: 'Present' },
  { key: 'absent', label: 'Absent' },
];

export default function StudentAttendanceHistoryScreen() {
  const router = useRouter();
  const guard = useStudentPortalGuard();
  const { clearStudentSession } = useAuth();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [historyData, setHistoryData] = useState(null);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const token = guard.status === 'ready' ? guard.studentSession.token : null;

  const loadHistory = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!token) {
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      if (refreshing) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      try {
        setErrorMessage('');
        const data = await authService.fetchStudentAttendanceHistory(token, {
          classId: selectedClassId,
          status: statusFilter,
        });
        setHistoryData(data || null);
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearStudentSession();
          return;
        }
        setErrorMessage(error?.message || 'Unable to load attendance history.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [clearStudentSession, selectedClassId, statusFilter, token]
  );

  useFocusEffect(
    useCallback(() => {
      loadHistory();
    }, [loadHistory])
  );

  useForegroundRefresh(() => loadHistory({ refreshing: true }), Boolean(token));

  if (guard.status === 'loading') {
    return <PortalLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const overall = historyData?.overall || {
    attended: 0,
    absent: 0,
    total: 0,
    percentage: null,
  };
  const classBreakdown = Array.isArray(historyData?.classBreakdown)
    ? historyData.classBreakdown
    : [];
  const records = Array.isArray(historyData?.records) ? historyData.records : [];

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
            onRefresh={() => loadHistory({ refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
      >
        <PortalSubpageHeader
          backLabel="Dashboard"
          onBack={() =>
            router.canGoBack() ? router.back() : router.replace('/student-dashboard')
          }
        />

        <View style={styles.titleBlock}>
          <Text style={styles.heading}>Attendance History</Text>
          <Text style={styles.subtitle}>
            Overall percentage and class-by-class attendance breakdown.
          </Text>
        </View>

        <PortalErrorBanner message={errorMessage} onRetry={() => loadHistory()} />

        {/* Overall Summary */}
        <View style={styles.summaryRow}>
          <View style={styles.statCard}>
            <Text style={styles.statVal}>
              {overall.percentage === null ? 'N/A' : `${overall.percentage}%`}
            </Text>
            <Text style={styles.statLbl}>Overall</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={[styles.statVal, { color: '#15803D' }]}>
              {overall.attended}
            </Text>
            <Text style={styles.statLbl}>Present</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={[styles.statVal, { color: '#B91C1C' }]}>
              {overall.absent}
            </Text>
            <Text style={styles.statLbl}>Absent</Text>
          </View>
        </View>

        {/* Class Breakdown */}
        {classBreakdown.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Class Percentages</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.breakdownStrip}
            >
              <Pressable
                onPress={() => setSelectedClassId('')}
                style={[
                  styles.classFilterCard,
                  !selectedClassId && styles.classFilterActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterTitle,
                    !selectedClassId && styles.filterTitleActive,
                  ]}
                >
                  All Classes
                </Text>
                <Text
                  style={[
                    styles.filterSub,
                    !selectedClassId && styles.filterSubActive,
                  ]}
                >
                  {overall.total} sessions
                </Text>
              </Pressable>

              {classBreakdown.map((cls) => {
                const active = selectedClassId === cls.classId;
                return (
                  <Pressable
                    key={cls.classId}
                    onPress={() => setSelectedClassId(cls.classId)}
                    style={[
                      styles.classFilterCard,
                      active && styles.classFilterActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterTitle,
                        active && styles.filterTitleActive,
                      ]}
                    >
                      {cls.subjectName}
                    </Text>
                    <Text
                      style={[
                        styles.filterSub,
                        active && styles.filterSubActive,
                      ]}
                    >
                      {cls.percentage === null
                        ? 'No sessions'
                        : `${cls.attended}/${cls.total} • ${cls.percentage}%`}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* Status Filter */}
        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setStatusFilter(f.key)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text
                  style={[styles.filterPillText, active && styles.filterPillTextActive]}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {isLoading && !historyData ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        ) : records.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No attendance records match</Text>
            <Text style={styles.emptySubtitle}>
              Your marked and closed attendance session records will appear here.
            </Text>
          </View>
        ) : (
          records.map((rec) => {
            const present = rec.status === 'present';
            return (
              <View key={rec.id} style={styles.recordCard}>
                <View style={styles.recordCopy}>
                  <Text style={styles.recordClass}>
                    {rec.subjectName} ({rec.topic})
                  </Text>
                  <Text style={styles.recordMeta}>
                    {formatPortalDate(rec.markedAt || rec.sessionStartedAt, {
                      includeTime: true,
                    })}
                  </Text>
                  {rec.correctionNote ? (
                    <Text style={styles.auditText}>
                      Adjusted by {rec.correctedByName || 'Teacher'}: "{rec.correctionNote}"
                    </Text>
                  ) : null}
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
      </ScrollView>
    </SafeAreaView>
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
  titleBlock: { gap: 4 },
  heading: { fontSize: 28, fontWeight: '700', color: COLORS.textPrimary },
  subtitle: { fontSize: 14, color: COLORS.textSecondary },
  summaryRow: { flexDirection: 'row', gap: 10 },
  statCard: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingVertical: 12,
    alignItems: 'center',
  },
  statVal: { fontSize: 20, fontWeight: '700', color: COLORS.primary },
  statLbl: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary },
  section: { gap: SPACING.xs + 2 },
  sectionTitle: { fontSize: 15.5, fontWeight: '700', color: COLORS.textPrimary },
  breakdownStrip: { gap: 10 },
  classFilterCard: {
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minWidth: 135,
    gap: 2,
  },
  classFilterActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primary,
  },
  filterTitle: { fontSize: 13.5, fontWeight: '700', color: COLORS.textPrimary },
  filterTitleActive: { color: COLORS.textOnPrimary },
  filterSub: { fontSize: 12, color: COLORS.textSecondary },
  filterSubActive: { color: '#DBEAFE' },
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
  filterPillText: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary },
  filterPillTextActive: { color: COLORS.textOnPrimary },
  emptyCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.lg,
    gap: 4,
  },
  emptyTitle: { fontSize: 15.5, fontWeight: '700', color: COLORS.textPrimary },
  emptySubtitle: { fontSize: 13.5, color: COLORS.textSecondary },
  recordCard: {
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
  recordCopy: { flex: 1, gap: 2 },
  recordClass: { fontSize: 14.5, fontWeight: '700', color: COLORS.textPrimary },
  recordMeta: { fontSize: 12.5, color: COLORS.textSecondary },
  auditText: { fontSize: 12, color: COLORS.primary },
  markPill: { borderRadius: RADII.pill, paddingHorizontal: 10, paddingVertical: 4 },
  markPresent: { backgroundColor: '#DCFCE7' },
  markAbsent: { backgroundColor: '#FEE2E2' },
  markText: { fontSize: 12, fontWeight: '700' },
  markPresentText: { color: '#15803D' },
  markAbsentText: { color: '#B91C1C' },
});
