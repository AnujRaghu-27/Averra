import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from './AverraLogo';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';

export function formatPortalDate(isoValue, { includeTime = false } = {}) {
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

export function useTeacherPortalGuard() {
  const { session, studentSession, adminSession, isRestoring } = useAuth();

  if (isRestoring) {
    return { status: 'loading', redirectHref: null, teacherSession: null };
  }
  if (adminSession?.user?.role === 'admin') {
    return { status: 'redirect', redirectHref: '/admin-portal/dashboard', teacherSession: null };
  }
  if (studentSession?.user?.role === 'student') {
    return { status: 'redirect', redirectHref: '/student-dashboard', teacherSession: null };
  }
  if (!session || session.user?.role !== 'teacher') {
    return { status: 'redirect', redirectHref: '/', teacherSession: null };
  }

  return { status: 'ready', redirectHref: null, teacherSession: session };
}

export function useStudentPortalGuard() {
  const { studentSession, session, adminSession, isRestoring } = useAuth();

  if (isRestoring) {
    return { status: 'loading', redirectHref: null, studentSession: null };
  }
  if (adminSession?.user?.role === 'admin') {
    return { status: 'redirect', redirectHref: '/admin-portal/dashboard', studentSession: null };
  }
  if (session?.user?.role === 'teacher') {
    return { status: 'redirect', redirectHref: '/teacher-dashboard', studentSession: null };
  }
  if (!studentSession || studentSession.user?.role !== 'student') {
    return { status: 'redirect', redirectHref: '/', studentSession: null };
  }

  return { status: 'ready', redirectHref: null, studentSession };
}

export function PortalLoadingView() {
  return (
    <SafeAreaView style={styles.loadingContainer} edges={['top', 'bottom']}>
      <ActivityIndicator size="large" color={COLORS.primary} />
    </SafeAreaView>
  );
}

export function PortalSubpageHeader({
  backLabel = 'Dashboard',
  onBack,
  rightAction = null,
}) {
  return (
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

      {rightAction || <AverraLogo compact />}
    </View>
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
    gap: SPACING.sm,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  backButtonPressed: {
    backgroundColor: COLORS.surfaceMuted,
  },
  backFallback: {
    fontSize: 18,
    lineHeight: 18,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  backText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
});
