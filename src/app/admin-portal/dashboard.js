import { useCallback, useState } from 'react';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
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
import AverraLogo from '../../components/AverraLogo';
import { ADMIN_SECTIONS } from '../../constants/adminNavigation';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';

function formatCreatedDate(isoValue) {
  if (!isoValue) {
    return 'Date unavailable';
  }
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    return 'Date unavailable';
  }
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatRoleLabel(role) {
  if (role === 'teacher') {
    return 'Teacher';
  }
  if (role === 'student') {
    return 'Student';
  }
  return role || 'Account';
}

export default function AdminDashboardScreen() {
  const router = useRouter();
  const {
    adminSession,
    session,
    studentSession,
    isRestoring,
    verifyAdminAccess,
    signOutAdmin,
  } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [isVerifying, setIsVerifying] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dashboardData, setDashboardData] = useState(null);
  const [verificationError, setVerificationError] = useState('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const hasValidAdminSession =
    Boolean(adminSession?.token) && adminSession?.user?.role === 'admin';

  const loadDashboard = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!hasValidAdminSession) {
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
        const data = await verifyAdminAccess();
        setDashboardData(data || null);
      } catch (error) {
        if (error?.isNetworkError) {
          setVerificationError(
            error.message || 'Unable to verify Admin session with server.'
          );
        } else if (error?.status !== 401 && error?.status !== 403) {
          setVerificationError(
            error?.message || 'Unable to load Admin Dashboard.'
          );
        }
      } finally {
        setIsVerifying(false);
        setIsRefreshing(false);
      }
    },
    [hasValidAdminSession, verifyAdminAccess]
  );

  useFocusEffect(
    useCallback(() => {
      loadDashboard();
    }, [loadDashboard])
  );

  if (isRestoring || (hasValidAdminSession && isVerifying)) {
    return (
      <SafeAreaView style={styles.loadingContainer} edges={['top', 'bottom']}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

  if (session?.user?.role === 'teacher') {
    return <Redirect href="/teacher-dashboard" />;
  }

  if (studentSession?.user?.role === 'student') {
    return <Redirect href="/student-dashboard" />;
  }

  if (!adminSession || adminSession.user?.role !== 'admin') {
    return <Redirect href="/" />;
  }

  const adminUser = dashboardData?.admin || adminSession.user;
  const summary = dashboardData?.summary || null;
  const overview = dashboardData?.overview || null;
  const recentAccounts = Array.isArray(overview?.recentAccounts)
    ? overview.recentAccounts
    : [];

  const statCards = [
    {
      key: 'teachers',
      label: 'Total Teachers',
      value: overview?.totalTeachers ?? summary?.teachers ?? 0,
      symbol: 'person.2.fill',
      fallback: 'T',
    },
    {
      key: 'students',
      label: 'Total Students',
      value: overview?.totalStudents ?? summary?.students ?? 0,
      symbol: 'graduationcap.fill',
      fallback: 'S',
    },
    {
      key: 'active',
      label: 'Active Accounts',
      value: overview?.activeAccounts ?? summary?.active ?? 0,
      symbol: 'checkmark.circle.fill',
      fallback: '✓',
    },
    {
      key: 'inactive',
      label: 'Inactive Accounts',
      value: overview?.inactiveAccounts ?? summary?.inactive ?? 0,
      symbol: 'pause.circle.fill',
      fallback: '•',
    },
  ];

  const managementSections = ADMIN_SECTIONS.filter(
    (item) => item.key !== 'overview'
  );

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await signOutAdmin();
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
            accessibilityLabel="Admin Logout"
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

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.navStrip}
        >
          {ADMIN_SECTIONS.map((item) => {
            const isOverview = item.key === 'overview';
            return (
              <Pressable
                key={item.key}
                onPress={() => {
                  if (!isOverview) {
                    router.push(item.route);
                  }
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: isOverview }}
                style={[styles.navPill, isOverview && styles.navPillActive]}
              >
                <Text
                  style={[
                    styles.navPillText,
                    isOverview && styles.navPillTextActive,
                  ]}
                >
                  {item.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.titleBlock}>
          <View style={styles.statusPill}>
            <View style={styles.statusDot} />
            <Text style={styles.statusPillText}>Administrator • Verified Session</Text>
          </View>

          <Text style={[styles.heading, isCompact && styles.headingCompact]}>
            Admin Dashboard
          </Text>
          <Text style={styles.headingSubtext}>
            Monitor institutional accounts and navigate management modules.
          </Text>
        </View>

        {verificationError ? (
          <View style={styles.errorBanner} accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>{verificationError}</Text>
            <Pressable
              onPress={() => loadDashboard()}
              accessibilityRole="button"
              accessibilityLabel="Retry loading Admin Dashboard"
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
          <Text style={styles.adminName}>{adminUser.name}</Text>

          <View style={styles.divider} />

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Admin ID</Text>
            <Text style={styles.detailValue}>{adminUser.adminId}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Institutional Email</Text>
            <Text style={styles.detailValue} numberOfLines={1}>
              {adminUser.email}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Account Status</Text>
            <View style={styles.activeBadge}>
              <Text style={styles.activeBadgeText}>
                {adminUser.status === 'active' ? 'Active' : adminUser.status}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Overview</Text>
            <Text style={styles.sectionMeta}>Live accounts</Text>
          </View>

          <View style={styles.statsGrid}>
            {statCards.map((card) => (
              <View key={card.key} style={styles.statCard}>
                <View style={styles.statIconBadge}>
                  <SymbolView
                    name={card.symbol}
                    size={16}
                    tintColor={COLORS.primary}
                    fallback={
                      <Text style={styles.statIconFallback}>{card.fallback}</Text>
                    }
                  />
                </View>
                <Text style={styles.statValue}>{card.value}</Text>
                <Text style={styles.statLabel}>{card.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Recently Created Accounts</Text>
            <Text style={styles.sectionMeta}>{recentAccounts.length} shown</Text>
          </View>

          {recentAccounts.length > 0 ? (
            <View style={styles.listStack}>
              {recentAccounts.map((account) => {
                const isInactive = account.status !== 'active';
                return (
                  <View key={account.id} style={styles.recentCard}>
                    <View style={styles.recentTopRow}>
                      <View style={styles.recentIdentity}>
                        <Text style={styles.recentName} numberOfLines={1}>
                          {account.name}
                        </Text>
                        <Text style={styles.recentSubtext} numberOfLines={1}>
                          {account.institutionalId ||
                            account.teacherId ||
                            account.studentId ||
                            '—'}{' '}
                          • {formatRoleLabel(account.role)}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.accountStatusBadge,
                          isInactive && styles.accountStatusInactiveBadge,
                        ]}
                      >
                        <Text
                          style={[
                            styles.accountStatusText,
                            isInactive && styles.accountStatusInactiveText,
                          ]}
                        >
                          {account.status === 'active' ? 'Active' : 'Inactive'}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.recentDate}>
                      Created {formatCreatedDate(account.createdAt)}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No accounts created yet</Text>
              <Text style={styles.emptySubtitle}>
                Newly created Teacher and Student accounts will appear here.
              </Text>
            </View>
          )}
        </View>

        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Management Sections</Text>
            <Text style={styles.sectionMeta}>Quick navigation</Text>
          </View>

          <View style={styles.listStack}>
            {managementSections.map((section) => (
              <Pressable
                key={section.key}
                onPress={() => router.push(section.route)}
                accessibilityRole="button"
                accessibilityLabel={section.title}
                style={({ pressed }) => [
                  styles.navCard,
                  pressed && styles.navCardPressed,
                ]}
              >
                <View style={styles.navCardIcon}>
                  <SymbolView
                    name={section.symbol}
                    size={18}
                    tintColor={COLORS.primary}
                    fallback={
                      <Text style={styles.navCardFallback}>
                        {section.fallbackIcon}
                      </Text>
                    }
                  />
                </View>

                <View style={styles.navCardBody}>
                  <Text style={styles.navCardTitle}>{section.title}</Text>
                  <Text style={styles.navCardSubtitle} numberOfLines={1}>
                    {section.subtitle}
                  </Text>
                </View>

                <Text style={styles.navCardChevron}>›</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <Pressable
          onPress={handleLogout}
          disabled={isLoggingOut}
          accessibilityRole="button"
          accessibilityLabel="Log Out of Admin Dashboard"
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
    marginBottom: SPACING.md,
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
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.primary,
  },
  headerLogoutText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
  },
  navStrip: {
    gap: SPACING.sm,
    paddingBottom: SPACING.md,
  },
  navPill: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingVertical: SPACING.sm - 1,
    paddingHorizontal: SPACING.md,
  },
  navPillActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  navPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  navPillTextActive: {
    color: COLORS.textOnPrimary,
  },
  titleBlock: {
    marginTop: SPACING.xs,
    marginBottom: SPACING.lg,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
    marginBottom: SPACING.sm + 2,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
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
    letterSpacing: -0.6,
  },
  headingCompact: {
    fontSize: 25,
  },
  headingSubtext: {
    marginTop: SPACING.xs,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
  },
  errorBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
    color: '#B91C1C',
  },
  retryButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: '#FECACA',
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
  adminName: {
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
    gap: SPACING.sm,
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
  },
  sectionBlock: {
    marginBottom: SPACING.lg,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm + 2,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
    letterSpacing: -0.2,
  },
  sectionMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm + 2,
  },
  statCard: {
    width: '48.2%',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.md,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 1,
  },
  statIconBadge: {
    width: 34,
    height: 34,
    borderRadius: RADII.md - 2,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm + 2,
  },
  statIconFallback: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.primary,
  },
  statValue: {
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.primary,
    letterSpacing: -0.6,
  },
  statLabel: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  listStack: {
    gap: SPACING.sm + 2,
  },
  recentCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.md,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  recentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  recentIdentity: {
    flex: 1,
  },
  recentName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  recentSubtext: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  accountStatusBadge: {
    backgroundColor: COLORS.surfaceMuted,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
  },
  accountStatusInactiveBadge: {
    backgroundColor: '#F1F5F9',
  },
  accountStatusText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  accountStatusInactiveText: {
    color: COLORS.textSecondary,
  },
  recentDate: {
    marginTop: SPACING.xs + 2,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textMuted,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.lg,
    alignItems: 'flex-start',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  emptySubtitle: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  navCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    paddingVertical: SPACING.md - 2,
    paddingHorizontal: SPACING.md,
    gap: SPACING.md - 2,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  navCardPressed: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.accentSoft,
  },
  navCardIcon: {
    width: 40,
    height: 40,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navCardFallback: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.primary,
  },
  navCardBody: {
    flex: 1,
  },
  navCardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  navCardSubtitle: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  navCardChevron: {
    fontSize: 22,
    fontWeight: '600',
    color: COLORS.textMuted,
    lineHeight: 24,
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
    marginTop: SPACING.xs,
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
