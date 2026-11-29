import { useCallback, useRef, useState } from 'react';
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
  useStudentPortalGuard,
} from '../../components/PortalLayout';
import { PortalErrorBanner } from '../../components/PortalStatusBanner';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { useForegroundRefresh } from '../../hooks/useForegroundRefresh';
import { authService } from '../../services/authService';

export default function StudentClassesScreen() {
  const router = useRouter();
  const guard = useStudentPortalGuard();
  const { clearStudentSession } = useAuth();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [classes, setClasses] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const token = guard.status === 'ready' ? guard.studentSession.token : null;
  const hasLoadedRef = useRef(false);

  const loadClasses = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!token) {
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
        const data = await authService.fetchStudentClasses(token);
        setClasses(Array.isArray(data?.classes) ? data.classes : []);
        hasLoadedRef.current = true;
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearStudentSession();
          return;
        }
        setErrorMessage(error?.message || 'Unable to load classes.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [clearStudentSession, token]
  );

  useFocusEffect(
    useCallback(() => {
      loadClasses();
    }, [loadClasses])
  );

  useForegroundRefresh(() => loadClasses({ refreshing: true }), Boolean(token));

  if (guard.status === 'loading') {
    return <PortalLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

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
            onRefresh={() => loadClasses({ refreshing: true })}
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
          <Text style={styles.heading}>All Classes</Text>
          <Text style={styles.subtitle}>
            {classes.length} institution class(es) automatically available
          </Text>
        </View>

        <PortalErrorBanner message={errorMessage} onRetry={() => loadClasses()} />

        {isLoading && classes.length === 0 ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        ) : classes.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No classes created yet</Text>
            <Text style={styles.emptySubtitle}>
              Classes added by your teachers automatically appear here without any join code.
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
              style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
            >
              <View style={styles.cardTop}>
                <View style={styles.cardCopy}>
                  <Text style={styles.className}>{cls.subjectName}</Text>
                  <Text style={styles.topicText}>
                    {cls.topic} • {cls.teacherName}
                  </Text>
                </View>
                <View style={styles.pctBadge}>
                  <Text style={styles.pctText}>
                    {cls.attendance?.percentage === null
                      ? 'New'
                      : `${cls.attendance.attended}/${cls.attendance.total} • ${cls.attendance.percentage}%`}
                  </Text>
                </View>
              </View>

              {cls.hasActiveSession ? (
                <Text style={styles.liveNotice}>
                  ● Active attendance session open now
                </Text>
              ) : null}
            </Pressable>
          ))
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
  titleBlock: { gap: 2 },
  heading: { fontSize: 28, fontWeight: '700', color: COLORS.textPrimary },
  subtitle: { fontSize: 13.5, color: COLORS.textSecondary },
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
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md + 2,
    gap: 6,
  },
  cardPressed: { opacity: 0.85 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  cardCopy: { flex: 1, gap: 2 },
  className: { fontSize: 16.5, fontWeight: '700', color: COLORS.textPrimary },
  topicText: { fontSize: 13, color: COLORS.textSecondary },
  pctBadge: {
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pctText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  liveNotice: { fontSize: 12.5, fontWeight: '700', color: '#15803D' },
});
