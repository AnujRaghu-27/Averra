import { useEffect, useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from './AverraLogo';
import { ADMIN_SECTIONS } from '../constants/adminNavigation';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';

export default function AdminSectionPlaceholder({
  sectionKey,
  title,
  description,
  plannedCapabilities = [],
}) {
  const router = useRouter();
  const {
    adminSession,
    session,
    studentSession,
    isRestoring,
    verifyAdminAccess,
  } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;
  const [isVerifying, setIsVerifying] = useState(true);

  const hasValidAdminSession =
    Boolean(adminSession?.token) && adminSession?.user?.role === 'admin';

  useEffect(() => {
    let isMounted = true;

    async function checkAccess() {
      if (!hasValidAdminSession) {
        if (isMounted) {
          setIsVerifying(false);
        }
        return;
      }

      try {
        await verifyAdminAccess();
      } catch {
        // Invalid sessions are cleared by AuthContext and redirected below.
      } finally {
        if (isMounted) {
          setIsVerifying(false);
        }
      }
    }

    checkAccess();
    return () => {
      isMounted = false;
    };
  }, [hasValidAdminSession, verifyAdminAccess]);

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

  const sectionMeta = ADMIN_SECTIONS.find((item) => item.key === sectionKey);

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
      >
        <View style={styles.topRow}>
          <Pressable
            onPress={() => router.replace('/admin-portal/dashboard')}
            accessibilityRole="button"
            accessibilityLabel="Back to Admin Overview"
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.backButtonPressed,
            ]}
          >
            <SymbolView
              name="chevron.left"
              size={14}
              weight="semibold"
              tintColor={COLORS.textPrimary}
              fallback={<Text style={styles.backFallback}>‹</Text>}
            />
            <Text style={styles.backText}>Overview</Text>
          </Pressable>

          <AverraLogo compact />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.navStrip}
        >
          {ADMIN_SECTIONS.map((item) => {
            const isActive = item.key === sectionKey;
            return (
              <Pressable
                key={item.key}
                onPress={() => {
                  if (!isActive) {
                    router.replace(item.route);
                  }
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                style={[styles.navPill, isActive && styles.navPillActive]}
              >
                <Text
                  style={[
                    styles.navPillText,
                    isActive && styles.navPillTextActive,
                  ]}
                >
                  {item.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.titleBlock}>
          <View style={styles.sectionBadge}>
            <Text style={styles.sectionBadgeText}>Admin Module • Coming Next</Text>
          </View>
          <Text style={[styles.heading, isCompact && styles.headingCompact]}>
            {title}
          </Text>
          <Text style={styles.subtext}>{description}</Text>
        </View>

        <View style={styles.placeholderCard}>
          <View style={styles.iconCircle}>
            <SymbolView
              name={sectionMeta?.symbol || 'rectangle.stack.fill'}
              size={24}
              tintColor={COLORS.primary}
              fallback={
                <Text style={styles.iconFallback}>
                  {sectionMeta?.fallbackIcon || '•'}
                </Text>
              }
            />
          </View>

          <Text style={styles.cardTitle}>Module Foundation Ready</Text>
          <Text style={styles.cardBody}>
            Navigation and Admin route protection for {title} are configured. Full
            management controls will be added in an upcoming stage.
          </Text>

          {plannedCapabilities.length > 0 ? (
            <View style={styles.listBlock}>
              {plannedCapabilities.map((item) => (
                <View key={item} style={styles.listRow}>
                  <View style={styles.listDot} />
                  <Text style={styles.listText}>{item}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <Pressable
          onPress={() => router.replace('/admin-portal/dashboard')}
          accessibilityRole="button"
          accessibilityLabel="Return to Admin Overview"
          style={({ pressed }) => [
            styles.primaryButton,
            pressed && styles.primaryButtonPressed,
          ]}
        >
          <Text style={styles.primaryButtonText}>Back to Admin Overview</Text>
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
  backButton: {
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
  backButtonPressed: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.borderStrong,
  },
  backFallback: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginTop: -2,
  },
  backText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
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
    marginTop: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  sectionBadge: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
    marginBottom: SPACING.sm + 2,
  },
  sectionBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  heading: {
    fontSize: 27,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
  headingCompact: {
    fontSize: 24,
  },
  subtext: {
    marginTop: SPACING.xs + 2,
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textSecondary,
  },
  placeholderCard: {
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
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  iconFallback: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.primary,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: SPACING.xs + 2,
  },
  cardBody: {
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.textSecondary,
  },
  listBlock: {
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: SPACING.sm,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
  },
  listDot: {
    width: 6,
    height: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  listText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.textPrimary,
    fontWeight: '500',
  },
  primaryButton: {
    width: '100%',
    height: 54,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 3,
  },
  primaryButtonPressed: {
    backgroundColor: COLORS.primaryPressed,
    transform: [{ scale: 0.985 }],
  },
  primaryButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
  },
});
