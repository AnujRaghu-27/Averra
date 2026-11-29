import { useCallback, useState } from 'react';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  ActivityIndicator,
  Platform,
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
  useTeacherPortalGuard,
} from '../../components/PortalLayout';
import {
  PortalErrorBanner,
  PortalSuccessBanner,
} from '../../components/PortalStatusBanner';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';

export default function TeacherClassReportScreen() {
  const router = useRouter();
  const { classId } = useLocalSearchParams();
  const resolvedClassId = Array.isArray(classId) ? classId[0] : classId;

  const guard = useTeacherPortalGuard();
  const { clearLocalSession } = useAuth();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [report, setReport] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  const token = guard.status === 'ready' ? guard.teacherSession.token : null;

  const loadReport = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!token || !resolvedClassId) {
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
        const data = await authService.fetchTeacherClassReport(
          token,
          resolvedClassId
        );
        setReport(data || null);
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearLocalSession();
          return;
        }
        setErrorMessage(error?.message || 'Unable to load attendance report.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [clearLocalSession, resolvedClassId, token]
  );

  useFocusEffect(
    useCallback(() => {
      loadReport();
    }, [loadReport])
  );

  if (guard.status === 'loading') {
    return <PortalLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const handleExportCsv = async () => {
    if (isExporting || !resolvedClassId) {
      return;
    }
    setIsExporting(true);
    setErrorMessage('');
    try {
      const csvResponse = await authService.downloadTeacherClassReportCsv(
        token,
        resolvedClassId
      );
      if (Platform.OS === 'web') {
        setInfoMessage('CSV report generated successfully.');
        return;
      }

      const fileName = csvResponse.fileName || 'averra-attendance-report.csv';
      const targetFile = new File(Paths.cache, fileName);
      targetFile.create({ overwrite: true });
      await targetFile.write(csvResponse.text);

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(targetFile.uri, {
          mimeType: 'text/csv',
          dialogTitle: 'Export Attendance Report CSV',
        });
      }
      setInfoMessage(`Report saved (${fileName}).`);
    } catch (error) {
      setErrorMessage(error?.message || 'Unable to export CSV report.');
    } finally {
      setIsExporting(false);
    }
  };

  const summary = report?.summary || null;
  const studentReports = Array.isArray(report?.studentReports)
    ? report.studentReports
    : [];
  const sessions = Array.isArray(report?.sessions) ? report.sessions : [];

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
            onRefresh={() => loadReport({ refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
      >
        <PortalSubpageHeader
          backLabel="Class"
          onBack={() =>
            router.canGoBack()
              ? router.back()
              : router.replace('/teacher-portal/classes')
          }
        />

        <PortalErrorBanner message={errorMessage} onRetry={() => loadReport()} />
        <PortalSuccessBanner
          message={infoMessage}
          onDismiss={() => setInfoMessage('')}
        />

        {isLoading && !report ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        ) : report ? (
          <>
            <View style={styles.titleBlock}>
              <Text style={styles.heading}>Attendance Report</Text>
              <Text style={styles.subtitle}>
                {report.class.subjectName} — {report.class.topic}
              </Text>
            </View>

            <View style={styles.summaryGrid}>
              <View style={styles.statCard}>
                <Text style={styles.statValue}>
                  {summary?.overallPercentage === null
                    ? 'N/A'
                    : `${summary.overallPercentage}%`}
                </Text>
                <Text style={styles.statLabel}>Overall Rate</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.statValue}>{summary?.totalSessions ?? 0}</Text>
                <Text style={styles.statLabel}>Sessions</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.statValue}>{summary?.totalStudents ?? 0}</Text>
                <Text style={styles.statLabel}>Students</Text>
              </View>
            </View>

            <Pressable
              onPress={handleExportCsv}
              disabled={isExporting}
              style={({ pressed }) => [
                styles.exportBtn,
                pressed && !isExporting && styles.exportBtnPressed,
              ]}
            >
              {isExporting ? (
                <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
              ) : (
                <Text style={styles.exportBtnText}>Export CSV Attendance Report</Text>
              )}
            </Pressable>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                Student Breakdown ({studentReports.length})
              </Text>
              {studentReports.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>No student attendance data</Text>
                  <Text style={styles.emptySubtitle}>
                    Student percentages will populate after completing attendance sessions.
                  </Text>
                </View>
              ) : (
                studentReports.map((stu) => (
                  <View key={stu.studentAccountId} style={styles.rowCard}>
                    <View style={styles.rowCopy}>
                      <Text style={styles.rowTitle}>{stu.name}</Text>
                      <Text style={styles.rowMeta}>
                        {stu.studentId} • {stu.attended} present / {stu.absent} absent ({stu.total} sessions)
                      </Text>
                    </View>
                    <View style={styles.percentPill}>
                      <Text style={styles.percentText}>
                        {stu.percentage === null ? 'N/A' : `${stu.percentage}%`}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Session History ({sessions.length})</Text>
              {sessions.map((sess) => (
                <Pressable
                  key={sess.id}
                  onPress={() =>
                    router.push(
                      `/teacher-portal/session?id=${encodeURIComponent(sess.id)}`
                    )
                  }
                  style={styles.rowCard}
                >
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle}>
                      {formatPortalDate(sess.startedAt, { includeTime: true })}
                    </Text>
                    <Text style={styles.rowMeta}>
                      {sess.presentCount} present • {sess.absentCount} absent
                    </Text>
                  </View>
                  <Text style={styles.percentText}>
                    {sess.attendancePercentage === null
                      ? 'N/A'
                      : `${sess.attendancePercentage}%`}
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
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
  titleBlock: { gap: 2 },
  heading: { fontSize: 27, fontWeight: '700', color: COLORS.textPrimary },
  subtitle: { fontSize: 14, color: COLORS.textSecondary },
  summaryGrid: { flexDirection: 'row', gap: 10 },
  statCard: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: 12,
    alignItems: 'center',
  },
  statValue: { fontSize: 20, fontWeight: '700', color: COLORS.primary },
  statLabel: { fontSize: 11.5, color: COLORS.textSecondary, fontWeight: '600' },
  exportBtn: {
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    alignItems: 'center',
  },
  exportBtnPressed: { backgroundColor: COLORS.primaryPressed },
  exportBtnText: {
    color: COLORS.textOnPrimary,
    fontSize: 14.5,
    fontWeight: '700',
  },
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
  rowCard: {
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
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 14.5, fontWeight: '700', color: COLORS.textPrimary },
  rowMeta: { fontSize: 12.5, color: COLORS.textSecondary },
  percentPill: {
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  percentText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
});
