import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from './AverraLogo';
import { ADMIN_SECTIONS } from '../constants/adminNavigation';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';

export function formatAdminDate(isoValue, { includeTime = false } = {}) {
  if (!isoValue) {
    return null;
  }
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  if (includeTime) {
    return parsed.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function useAdminPortalGuard() {
  const { adminSession, session, studentSession, isRestoring } = useAuth();

  if (isRestoring) {
    return { status: 'loading', redirectHref: null, adminSession: null };
  }
  if (session?.user?.role === 'teacher') {
    return { status: 'redirect', redirectHref: '/teacher-dashboard', adminSession: null };
  }
  if (studentSession?.user?.role === 'student') {
    return { status: 'redirect', redirectHref: '/student-dashboard', adminSession: null };
  }
  if (!adminSession || adminSession.user?.role !== 'admin') {
    return { status: 'redirect', redirectHref: '/', adminSession: null };
  }

  return { status: 'ready', redirectHref: null, adminSession };
}

export function AdminLoadingView() {
  return (
    <SafeAreaView style={styles.loadingContainer} edges={['top', 'bottom']}>
      <ActivityIndicator size="large" color={COLORS.primary} />
    </SafeAreaView>
  );
}

export function AdminSubpageHeader({
  backLabel = 'Overview',
  onBack,
  activeSectionKey = null,
  onSelectSection,
  showSectionStrip = true,
}) {
  return (
    <>
      <View style={styles.topRow}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={`Back to ${backLabel}`}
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
          <Text style={styles.backText}>{backLabel}</Text>
        </Pressable>

        <AverraLogo compact />
      </View>

      {showSectionStrip ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.navStrip}
        >
          {ADMIN_SECTIONS.map((item) => {
            const isActive = item.key === activeSectionKey;
            return (
              <Pressable
                key={item.key}
                onPress={() => onSelectSection?.(item, isActive)}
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
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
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
});
